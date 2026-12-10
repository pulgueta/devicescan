import type { ImagePipeline, PipelineRun, ResizeRun, TemporaryFiles } from "./ports";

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
  total: StageTime;
  limitMs: number;
  /** True when each run is in the limit. */
  pass: boolean;
  imageUri: string;
  thumbnail: {
    time: StageTime;
    maxEdge: number;
    width: number;
    height: number;
    imageUri: string;
  };
  /** The page from the test photo that stores its pixels turned, with an EXIF orientation tag. */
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
};

const RUNS = 5;
// The M0 gate of the v1 spec: a page is ready in 1.5 s or less.
const LIMIT_MS = 1500;
const INPUT = "pipeline-check-input.jpg";
const OUTPUT = "pipeline-check-output.jpg";
const THUMBNAIL = "pipeline-check-thumbnail.jpg";
const TURNED_OUTPUT = "pipeline-check-turned-output.jpg";
const THUMBNAIL_EDGE = 400;
// A phone that is held upright writes this orientation: the pixels turned 90 degrees.
const TURNED_ORIENTATION = 6;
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

/**
 * Proves on the device that the native pipeline is fast enough and reads photos upright: writes a
 * synthetic 12-megapixel photo, processes it 5 times and measures each stage, makes a 400-pixel
 * thumbnail of it 5 times, then processes the same photo stored turned with EXIF orientation 6. The
 * photo is removed at the end. The pages and the thumbnail stay for the screen to show, until
 * `removePipelineCheckFiles` removes them.
 */
export async function runPipelineCheck(deps: PipelineCheckDeps): Promise<PipelineCheckResult> {
  const { pipeline, files } = deps;
  await removePipelineCheckFiles(files);

  const runs: PipelineRun[] = [];
  const resizes: ResizeRun[] = [];
  let turned: PipelineRun;
  try {
    const corners = await pipeline.writeTestPhoto(files.path(INPUT), 1);
    // One run at a time, so that runs do not share the processor.
    for (let index = 0; index < RUNS; index++) {
      // oxlint-disable-next-line no-await-in-loop -- One run at a time.
      runs.push(await pipeline.process(files.path(INPUT), corners, files.path(OUTPUT)));
    }
    for (let index = 0; index < RUNS; index++) {
      // oxlint-disable-next-line no-await-in-loop -- One run at a time.
      resizes.push(await pipeline.resize(files.path(INPUT), files.path(THUMBNAIL), THUMBNAIL_EDGE));
    }
    const turnedCorners = await pipeline.writeTestPhoto(files.path(INPUT), TURNED_ORIENTATION);
    turned = await pipeline.process(files.path(INPUT), turnedCorners, files.path(TURNED_OUTPUT));
  } finally {
    await files.remove(INPUT);
  }

  const totals = runs.map((run) => STAGES.reduce((sum, stage) => sum + stage.ms(run), 0));
  const total = stageTime("Total", totals);
  const last = runs.at(-1);
  const lastResize = resizes.at(-1);
  const isUpright =
    turned.sourceWidth === last?.sourceWidth &&
    turned.sourceHeight === last.sourceHeight &&
    turned.width === last.width &&
    turned.height === last.height;

  return {
    runs: runs.length,
    width: last?.width ?? 0,
    height: last?.height ?? 0,
    sourceWidth: last?.sourceWidth ?? 0,
    sourceHeight: last?.sourceHeight ?? 0,
    workingWidth: last?.workingWidth ?? 0,
    workingHeight: last?.workingHeight ?? 0,
    stages: STAGES.map((stage) => stageTime(stage.label, runs.map(stage.ms))),
    total,
    limitMs: LIMIT_MS,
    pass: Math.max(...totals) <= LIMIT_MS,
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
  };
}

/** Removes the files of the pipeline check. */
export async function removePipelineCheckFiles(files: TemporaryFiles): Promise<void> {
  await files.remove(INPUT);
  await files.remove(OUTPUT);
  await files.remove(THUMBNAIL);
  await files.remove(TURNED_OUTPUT);
}
