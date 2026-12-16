import { NEW_PAGE_SETTINGS } from "@/library/domain/page";

import type {
  CropAid,
  ImagePipeline,
  PipelineRun,
  Point,
  Quad,
  ResizeRun,
  Segment,
  TemporaryFiles,
} from "./ports";

export type PipelineCheckDeps = {
  pipeline: ImagePipeline;
  files: TemporaryFiles;
};

export type StageTime = {
  label: string;
  medianMs: number;
  maxMs: number;
};

export type PipelineCheckResult = {
  runs: number;
  width: number;
  height: number;
  /** The upright size of the test photo. */
  sourceWidth: number;
  sourceHeight: number;
  /** The size that the perspective step used. */
  workingWidth: number;
  workingHeight: number;
  stages: StageTime[];
  /** The outline detection in each page run, as in the import. */
  detect: {
    time: StageTime;
    /** True when the last detection found an outline. */
    found: boolean;
    /** True when each corner of the last outline is near the same corner of the test photo. */
    correct: boolean;
  };
  /** Each run is one page run with the outline detection: the call of the import. */
  total: StageTime;
  limitMs: number;
  /** True when each run is in the limit and the outline is correct. */
  pass: boolean;
  imageUri: string;
  thumbnail: {
    time: StageTime;
    maxEdge: number;
    width: number;
    height: number;
    imageUri: string;
  };
  /**
   * The page from the test photo that stores its pixels turned, with an EXIF orientation tag. It
   * uses the corners of the last page run, so that the two pages have the same size.
   */
  orientation: {
    exifOrientation: number;
    /** True when the source and the page have the same size as from the upright test photo. */
    pass: boolean;
    sourceWidth: number;
    sourceHeight: number;
    width: number;
    height: number;
    imageUri: string;
  };
  /**
   * The crop data (`prepareCrop`) of the upright test photo, 5 times, and of the turned test photo.
   * The time is measured in JavaScript, thus it includes the call to the native code.
   */
  crop: {
    time: StageTime;
    displayEdge: number;
    sourceWidth: number;
    sourceHeight: number;
    displayWidth: number;
    displayHeight: number;
    /** The number of segments of the last crop data of the upright photo. */
    segments: number;
    /** The number of sides of the test page (0 to 4) with a segment near them. */
    sidesCovered: number;
    outlineFound: boolean;
    /** True when each corner of the outline is near the same corner of the test photo. */
    outlineCorrect: boolean;
    turned: { sourceWidth: number; sourceHeight: number; outlineCorrect: boolean };
    /**
     * True when the source sizes of the two photos are the size of the page run, the display copy
     * has a long edge of `displayEdge` or less and the shape of the photo, the two outlines are
     * correct, and the 4 sides have a segment.
     */
    pass: boolean;
  };
};

const RUNS = 5;
// The M0 gate of the v1 spec: a page is ready in 1.5 s or less.
const LIMIT_MS = 1500;
const INPUT = "pipeline-check-input.jpg";
const OUTPUT = "pipeline-check-output.jpg";
const THUMBNAIL = "pipeline-check-thumbnail.jpg";
const TURNED_OUTPUT = "pipeline-check-turned-output.jpg";
const CROP_DISPLAY = "pipeline-check-crop-display.jpg";
// The long edge of the display copy of the crop editor.
const DISPLAY_EDGE = 2048;
const THUMBNAIL_EDGE = 400;
// The largest distance between a detected corner and the corner of the test photo, for a long edge
// of 4,032 pixels (12 megapixels). The distance changes with the long edge of the photo.
const MAX_CORNER_ERROR = 20;
const TWELVE_MP_EDGE = 4032;
// A phone that is held upright writes this orientation: the pixels turned 90 degrees.
const TURNED_ORIENTATION = 6;
const detectMs = (run: PipelineRun) => run.detect?.detectMs ?? 0;
const STAGES = [
  { label: "Decode", ms: (run: PipelineRun) => run.decodeMs },
  { label: "Perspective", ms: (run: PipelineRun) => run.perspectiveMs },
  { label: "Enhance", ms: (run: PipelineRun) => run.enhanceMs },
  { label: "Encode", ms: (run: PipelineRun) => run.encodeMs },
];

const round = (ms: number) => Math.round(ms * 10) / 10;

function stageTime(label: string, times: number[]): StageTime {
  // Hermes has no toSorted.
  const sorted = [...times].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? (sorted[middle] ?? 0)
      : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
  return { label, medianMs: round(median), maxMs: round(Math.max(...times)) };
}

/** True when each corner of `found` is `maxError` pixels or less from the same corner of `known`. */
function isNear(found: Quad, known: Quad, maxError: number): boolean {
  const names = ["topLeft", "topRight", "bottomRight", "bottomLeft"] as const;
  return names.every(
    (name) => Math.hypot(found[name].x - known[name].x, found[name].y - known[name].y) <= maxError,
  );
}

/**
 * True when a segment is near the side from `a` to `b`: each end is `maxError` pixels or less from
 * the line of the side, and the segment overlaps the side.
 */
function isNearSide(segment: Segment, a: Point, b: Point, maxError: number): boolean {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const offset = (p: Point) => Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux);
  const along = (p: Point) => (p.x - a.x) * ux + (p.y - a.y) * uy;
  const first = Math.min(along(segment.start), along(segment.end));
  const last = Math.max(along(segment.start), along(segment.end));
  return (
    offset(segment.start) <= maxError &&
    offset(segment.end) <= maxError &&
    last > 0 &&
    first < length
  );
}

/** The number of sides of `page` with a segment near them. */
function sidesCovered(segments: readonly Segment[], page: Quad, maxError: number): number {
  const corners = [page.topLeft, page.topRight, page.bottomRight, page.bottomLeft];
  return corners.filter((a, index) => {
    const b = corners[(index + 1) % 4] ?? a;
    return segments.some((segment) => isNearSide(segment, a, b, maxError));
  }).length;
}

/** Gives the crop data and the time of the call in milliseconds. */
async function timedCrop(
  pipeline: ImagePipeline,
  files: TemporaryFiles,
): Promise<{ aid: CropAid; ms: number }> {
  const start = performance.now();
  const aid = await pipeline.prepareCrop(files.path(INPUT), files.path(CROP_DISPLAY), DISPLAY_EDGE);
  return { aid, ms: performance.now() - start };
}

/** The four corners of the full photo. */
function fullFrame(width: number, height: number): Quad {
  return {
    topLeft: { x: 0, y: 0 },
    topRight: { x: width, y: 0 },
    bottomRight: { x: width, y: height },
    bottomLeft: { x: 0, y: height },
  };
}

/**
 * Proves on the device that the native pipeline is fast enough, finds the page and reads photos
 * upright: writes a synthetic 12-megapixel photo, processes it 5 times as the import does (one call
 * that finds the outline and makes the page), measures each stage and compares the outline with the
 * known corners, makes a 400-pixel thumbnail of it 5 times, gets the crop data of the manual crop 5
 * times, then processes the same photo stored turned with EXIF orientation 6 and gets its crop data.
 * The photo and the display copy of the crop are removed at the end. The pages and the thumbnail
 * stay for the screen to show, until `removePipelineCheckFiles` removes them.
 */
export async function runPipelineCheck(deps: PipelineCheckDeps): Promise<PipelineCheckResult> {
  const { pipeline, files } = deps;
  await removePipelineCheckFiles(files);

  const runs: PipelineRun[] = [];
  const resizes: ResizeRun[] = [];
  const cropTimes: number[] = [];
  let cropAid: CropAid | undefined;
  let turnedCropAid: CropAid;
  let turned: PipelineRun;
  let corners: Quad;
  try {
    corners = await pipeline.writeTestPhoto(files.path(INPUT), 1);
    // One run at a time, so that runs do not share the processor.
    for (let index = 0; index < RUNS; index++) {
      runs.push(
        // oxlint-disable-next-line no-await-in-loop -- One run at a time.
        await pipeline.process(
          files.path(INPUT),
          null,
          files.path(OUTPUT),
          "colour",
          1,
          NEW_PAGE_SETTINGS.removeShadows,
        ),
      );
    }
    for (let index = 0; index < RUNS; index++) {
      // oxlint-disable-next-line no-await-in-loop -- One run at a time.
      resizes.push(await pipeline.resize(files.path(INPUT), files.path(THUMBNAIL), THUMBNAIL_EDGE));
    }
    for (let index = 0; index < RUNS; index++) {
      // oxlint-disable-next-line no-await-in-loop -- One run at a time.
      const { aid, ms } = await timedCrop(pipeline, files);
      cropAid = aid;
      cropTimes.push(ms);
    }
    const lastRun = runs.at(-1);
    const usedCorners =
      lastRun?.detect?.corners ?? fullFrame(lastRun?.sourceWidth ?? 0, lastRun?.sourceHeight ?? 0);
    await pipeline.writeTestPhoto(files.path(INPUT), TURNED_ORIENTATION);
    turned = await pipeline.process(
      files.path(INPUT),
      usedCorners,
      files.path(TURNED_OUTPUT),
      "colour",
      1,
      NEW_PAGE_SETTINGS.removeShadows,
    );
    turnedCropAid = (await timedCrop(pipeline, files)).aid;
  } finally {
    await files.remove(INPUT);
    await files.remove(CROP_DISPLAY);
  }

  const totals = runs.map(
    (run) => detectMs(run) + STAGES.reduce((sum, stage) => sum + stage.ms(run), 0),
  );
  const total = stageTime("Total", totals);
  const last = runs.at(-1);
  const lastResize = resizes.at(-1);
  const isUpright =
    turned.sourceWidth === last?.sourceWidth &&
    turned.sourceHeight === last.sourceHeight &&
    turned.width === last.width &&
    turned.height === last.height;
  const lastCorners = last?.detect?.corners ?? null;
  const maxError =
    (MAX_CORNER_ERROR * Math.max(last?.sourceWidth ?? 0, last?.sourceHeight ?? 0)) / TWELVE_MP_EDGE;
  const isCorrect = lastCorners !== null && isNear(lastCorners, corners, maxError);

  // RUNS is more than 0, thus `cropAid` is set: the turned photo is only for the type.
  const crop = cropAid ?? turnedCropAid;
  const isSameSource = (aid: CropAid) =>
    aid.sourceWidth === last?.sourceWidth && aid.sourceHeight === last.sourceHeight;
  const { sourceWidth, sourceHeight, displayWidth, displayHeight } = crop;
  // The display copy has the shape of the photo: each edge is 1 pixel or less from the edge of the
  // photo at the scale of the long edge.
  const displayLong = Math.max(displayWidth, displayHeight);
  const scale = displayLong / Math.max(sourceWidth, sourceHeight);
  const isDisplaySize =
    displayLong <= DISPLAY_EDGE &&
    Math.abs(displayWidth - sourceWidth * scale) <= 1 &&
    Math.abs(displayHeight - sourceHeight * scale) <= 1;
  const covered = sidesCovered(crop.segments, corners, maxError);
  const isOutlineCorrect = crop.outline !== null && isNear(crop.outline, corners, maxError);
  const isTurnedOutlineCorrect =
    turnedCropAid.outline !== null && isNear(turnedCropAid.outline, corners, maxError);

  return {
    runs: runs.length,
    width: last?.width ?? 0,
    height: last?.height ?? 0,
    sourceWidth: last?.sourceWidth ?? 0,
    sourceHeight: last?.sourceHeight ?? 0,
    workingWidth: last?.workingWidth ?? 0,
    workingHeight: last?.workingHeight ?? 0,
    stages: STAGES.map((stage) => stageTime(stage.label, runs.map(stage.ms))),
    detect: {
      time: stageTime("Detect", runs.map(detectMs)),
      found: lastCorners !== null,
      correct: isCorrect,
    },
    total,
    limitMs: LIMIT_MS,
    pass: Math.max(...totals) <= LIMIT_MS && isCorrect,
    imageUri: files.uri(OUTPUT),
    thumbnail: {
      time: stageTime(
        "Thumbnail",
        resizes.map((resize) => resize.totalMs),
      ),
      maxEdge: THUMBNAIL_EDGE,
      width: lastResize?.width ?? 0,
      height: lastResize?.height ?? 0,
      imageUri: files.uri(THUMBNAIL),
    },
    orientation: {
      exifOrientation: TURNED_ORIENTATION,
      pass: isUpright,
      sourceWidth: turned.sourceWidth,
      sourceHeight: turned.sourceHeight,
      width: turned.width,
      height: turned.height,
      imageUri: files.uri(TURNED_OUTPUT),
    },
    crop: {
      time: stageTime("Crop data", cropTimes),
      displayEdge: DISPLAY_EDGE,
      sourceWidth,
      sourceHeight,
      displayWidth,
      displayHeight,
      segments: crop.segments.length,
      sidesCovered: covered,
      outlineFound: crop.outline !== null,
      outlineCorrect: isOutlineCorrect,
      turned: {
        sourceWidth: turnedCropAid.sourceWidth,
        sourceHeight: turnedCropAid.sourceHeight,
        outlineCorrect: isTurnedOutlineCorrect,
      },
      pass:
        isSameSource(crop) &&
        isSameSource(turnedCropAid) &&
        isDisplaySize &&
        isOutlineCorrect &&
        isTurnedOutlineCorrect &&
        covered === 4,
    },
  };
}

/** Removes the files of the pipeline check. */
export async function removePipelineCheckFiles(files: TemporaryFiles): Promise<void> {
  await files.remove(INPUT);
  await files.remove(OUTPUT);
  await files.remove(THUMBNAIL);
  await files.remove(TURNED_OUTPUT);
  await files.remove(CROP_DISPLAY);
}
