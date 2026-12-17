import { describe, expect, test } from "bun:test";

import { removePipelineCheckFiles, runPipelineCheck } from "./pipeline-check";
import type {
  CropAid,
  DetectRun,
  ImagePipeline,
  PipelineRun,
  Point,
  Quad,
  ResizeRun,
  Segment,
  TemporaryFiles,
} from "./ports";

const CORNERS: Quad = {
  topLeft: { x: 400, y: 300 },
  topRight: { x: 3600, y: 350 },
  bottomRight: { x: 3500, y: 2700 },
  bottomLeft: { x: 500, y: 2650 },
};

// No time, so that the totals are the totals of the other stages.
const DETECTION: DetectRun = { corners: CORNERS, confidence: 0.97, detectMs: 0 };

const SIZES = {
  width: 3181,
  height: 2634,
  sourceWidth: 4032,
  sourceHeight: 3024,
  workingWidth: 4032,
  workingHeight: 3024,
};

function run(
  decodeMs: number,
  perspectiveMs: number,
  enhanceMs: number,
  encodeMs: number,
  detect: DetectRun | null = DETECTION,
): PipelineRun {
  return {
    decodeMs,
    perspectiveMs,
    enhanceMs,
    filterMs: enhanceMs,
    autoChoice: "colour",
    blurry: false,
    glare: false,
    encodeMs,
    ...SIZES,
    detect,
  };
}

const THUMBNAIL: ResizeRun = { width: 400, height: 300, totalMs: 40 };

/** The part of the side from `a` to `b` from 10 % to 90 % of its length, moved by `offset` in y. */
function onSide(a: Point, b: Point, offset = 0): Segment {
  const at = (t: number) => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) + offset });
  return { start: at(0.1), end: at(0.9) };
}

/** A segment on each side of the test page, and the outline of the test page. */
const CROP_AID: CropAid = {
  sourceWidth: 4032,
  sourceHeight: 3024,
  displayWidth: 2048,
  displayHeight: 1536,
  segments: [
    onSide(CORNERS.topLeft, CORNERS.topRight),
    onSide(CORNERS.topRight, CORNERS.bottomRight),
    onSide(CORNERS.bottomRight, CORNERS.bottomLeft),
    onSide(CORNERS.bottomLeft, CORNERS.topLeft),
  ],
  outline: CORNERS,
};

/** Five crop data of the upright photo with `upright`, then the crop data of the turned photo. */
function crops(upright: Partial<CropAid> = {}, turned: Partial<CropAid> = {}): CropAid[] {
  return [
    ...Array.from({ length: 5 }, () => ({ ...CROP_AID, ...upright })),
    { ...CROP_AID, ...turned },
  ];
}

/** Five page runs with the outline `detect`, then the run of the photo with EXIF orientation 6. */
function pageRuns(turned: Partial<PipelineRun> = {}, detect: DetectRun = DETECTION) {
  return [
    ...Array.from({ length: 5 }, () => run(1, 1, 1, 1, detect)),
    { ...run(1, 1, 1, 1, null), ...turned },
  ];
}

function fakes(
  runs: PipelineRun[],
  resizes: ResizeRun[] = Array.from({ length: 5 }, () => THUMBNAIL),
  cropAids: CropAid[] = crops(),
) {
  const calls: string[] = [];
  const pipeline: ImagePipeline = {
    writeTestPhoto: async (path, orientation) => {
      calls.push(`write ${path} ${orientation}`);
      return CORNERS;
    },
    process: async (inputPath, corners, outputPath, filter, intensity, removeShadows) => {
      calls.push(
        `process ${inputPath} ${outputPath} ${JSON.stringify(corners)} ${filter} ${intensity} ${removeShadows}`,
      );
      const next = runs.shift();
      if (next === undefined) throw new Error("No more runs.");
      return next;
    },
    resize: async (inputPath, outputPath, maxEdge) => {
      calls.push(`resize ${inputPath} ${outputPath} ${maxEdge}`);
      const next = resizes.shift();
      if (next === undefined) throw new Error("No more resizes.");
      return next;
    },
    exportPage: () => {
      throw new Error("The check does not export a page.");
    },
    writePdf: () => {
      throw new Error("The check does not write a PDF.");
    },
    preparePreview: () => {
      throw new Error("The check does not make a preview base.");
    },
    previewFilter: () => {
      throw new Error("The check does not filter a preview.");
    },
    prepareCrop: async (inputPath, displayPath, displayEdge) => {
      calls.push(`crop ${inputPath} ${displayPath} ${displayEdge}`);
      const next = cropAids.shift();
      if (next === undefined) throw new Error("No more crop data.");
      return next;
    },
  };
  const files: TemporaryFiles = {
    path: (name) => `/cache/${name}`,
    uri: (name) => `file:///cache/${name}`,
    remove: async (name) => {
      calls.push(`remove ${name}`);
    },
  };
  return { calls, deps: { pipeline, files } };
}

describe("runPipelineCheck", () => {
  test("processes the test photo 5 times and gives the median and maximum of each stage", async () => {
    const { deps } = fakes([
      run(100, 50, 30, 80),
      run(140, 40, 20, 90),
      run(120, 60, 25, 70),
      run(110, 45, 35, 85),
      run(400, 55, 40, 75),
      run(1, 1, 1, 1),
    ]);

    const result = await runPipelineCheck(deps);

    expect(result.stages).toEqual([
      { label: "Decode", medianMs: 120, maxMs: 400 },
      { label: "Perspective", medianMs: 50, maxMs: 60 },
      { label: "Enhance", medianMs: 30, maxMs: 40 },
      { label: "Encode", medianMs: 80, maxMs: 90 },
    ]);
    // The totals of the runs are 260, 290, 275, 275 and 570.
    expect(result.total).toEqual({ label: "Total", medianMs: 275, maxMs: 570 });
    expect(result.width).toBe(3181);
    expect(result.height).toBe(2634);
    expect(result.runs).toBe(5);
    expect(result.limitMs).toBe(1500);
    expect(result.pass).toBe(true);
    expect(result.imageUri).toBe("file:///cache/pipeline-check-output.jpg");
    expect(result.sourceWidth).toBe(4032);
    expect(result.sourceHeight).toBe(3024);
    expect(result.workingWidth).toBe(4032);
    expect(result.workingHeight).toBe(3024);
  });

  test("fails when one run takes more than 1,500 ms", async () => {
    const { deps } = fakes([
      run(100, 100, 100, 100),
      run(100, 100, 100, 100),
      run(100, 100, 100, 100),
      run(100, 100, 100, 100),
      run(1000, 300, 100, 101),
      run(1, 1, 1, 1),
    ]);

    const result = await runPipelineCheck(deps);

    expect(result.total).toEqual({ label: "Total", medianMs: 400, maxMs: 1501 });
    expect(result.pass).toBe(false);
  });

  test("passes when the slowest run takes exactly 1,500 ms", async () => {
    const { deps } = fakes([
      ...Array.from({ length: 5 }, () => run(600, 400, 200, 300)),
      run(1, 1, 1, 1),
    ]);

    expect((await runPipelineCheck(deps)).pass).toBe(true);
  });

  test("rounds the times to the nearest 0.1 ms", async () => {
    const { deps } = fakes([
      ...Array.from({ length: 5 }, () => run(100.04, 50.06, 30, 80)),
      run(1, 1, 1, 1),
    ]);

    const result = await runPipelineCheck(deps);

    expect(result.stages[0]).toEqual({ label: "Decode", medianMs: 100, maxMs: 100 });
    expect(result.stages[1]).toEqual({ label: "Perspective", medianMs: 50.1, maxMs: 50.1 });
    expect(result.total.medianMs).toBe(260.1);
  });

  test("writes the photos, uses their corners, and removes the photo but keeps the images to show", async () => {
    const { calls, deps } = fakes(pageRuns());

    await runPipelineCheck(deps);

    const input = "/cache/pipeline-check-input.jpg";
    const output = "/cache/pipeline-check-output.jpg";
    const thumbnail = "/cache/pipeline-check-thumbnail.jpg";
    const turnedOutput = "/cache/pipeline-check-turned-output.jpg";
    const display = "/cache/pipeline-check-crop-display.jpg";
    expect(calls).toEqual([
      "remove pipeline-check-input.jpg",
      "remove pipeline-check-output.jpg",
      "remove pipeline-check-thumbnail.jpg",
      "remove pipeline-check-turned-output.jpg",
      "remove pipeline-check-crop-display.jpg",
      `write ${input} 1`,
      // The path of the import: one call that finds the outline and makes the page.
      ...Array.from({ length: 5 }, () => `process ${input} ${output} null colour 1 false`),
      ...Array.from({ length: 5 }, () => `resize ${input} ${thumbnail} 400`),
      ...Array.from({ length: 5 }, () => `crop ${input} ${display} 2048`),
      `write ${input} 6`,
      // The corners that the last run used, so that the two pages can have the same size.
      `process ${input} ${turnedOutput} ${JSON.stringify(CORNERS)} colour 1 false`,
      `crop ${input} ${display} 2048`,
      "remove pipeline-check-input.jpg",
      "remove pipeline-check-crop-display.jpg",
    ]);
  });

  test("finds the outline of the test photo 5 times and adds the time of each detection to the total", async () => {
    const { deps } = fakes([
      ...[15, 20, 34.04, 17, 14].map((detectMs) => run(1, 1, 1, 1, { ...DETECTION, detectMs })),
      run(1, 1, 1, 1, null),
    ]);

    const result = await runPipelineCheck(deps);

    // The detections take 15, 20, 34, 17 and 14 ms. The other stages of each run take 4 ms.
    expect(result.detect).toEqual({
      time: { label: "Detect", medianMs: 17, maxMs: 34 },
      found: true,
      correct: true,
    });
    expect(result.total).toEqual({ label: "Total", medianMs: 21, maxMs: 38 });
  });

  test("fails the time gate when the detection makes a run longer than 1,500 ms", async () => {
    const { deps } = fakes([
      ...Array.from({ length: 5 }, () => run(600, 400, 200, 300, { ...DETECTION, detectMs: 1 })),
      run(1, 1, 1, 1, null),
    ]);

    const result = await runPipelineCheck(deps);

    expect(result.total.maxMs).toBe(1501);
    expect(result.pass).toBe(false);
  });

  test("tells when the detector finds no outline in the test photo", async () => {
    const { calls, deps } = fakes(pageRuns({}, { ...DETECTION, corners: null, confidence: 0.2 }));

    const result = await runPipelineCheck(deps);

    expect(result.detect.found).toBe(false);
    expect(result.detect.correct).toBe(false);
    expect(result.pass).toBe(false);
    // The last run used the full photo, thus the photo with EXIF orientation 6 uses it too.
    const fullPhoto = {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 4032, y: 0 },
      bottomRight: { x: 4032, y: 3024 },
      bottomLeft: { x: 0, y: 3024 },
    };
    expect(calls).toContain(
      `process /cache/pipeline-check-input.jpg /cache/pipeline-check-turned-output.jpg ${JSON.stringify(fullPhoto)} colour 1 false`,
    );
  });

  test("accepts an outline with each corner 20 pixels or less from the corner of the 12-megapixel test photo", async () => {
    const near = {
      ...CORNERS,
      bottomRight: { x: CORNERS.bottomRight.x + 12, y: CORNERS.bottomRight.y + 16 },
    };
    const { deps } = fakes(pageRuns({}, { ...DETECTION, corners: near }));

    const result = await runPipelineCheck(deps);

    expect(result.detect).toMatchObject({ found: true, correct: true });
    expect(result.pass).toBe(true);
  });

  test("tells that the outline is wrong when a corner is more than 20 pixels from the corner of the test photo", async () => {
    const far = { ...CORNERS, topLeft: { x: CORNERS.topLeft.x + 15, y: CORNERS.topLeft.y + 15 } };
    const { deps } = fakes(pageRuns({}, { ...DETECTION, corners: far }));

    const result = await runPipelineCheck(deps);

    expect(result.detect).toMatchObject({ found: true, correct: false });
    expect(result.pass).toBe(false);
  });

  test("scales the 20 pixels with the size of the test photo", async () => {
    // A photo with two times the width and the height of a 12-megapixel photo: 40 pixels.
    const large = { sourceWidth: 8064, sourceHeight: 6048 };
    const far = { ...CORNERS, topLeft: { x: CORNERS.topLeft.x + 21, y: CORNERS.topLeft.y + 21 } };
    const runs = [
      ...Array.from({ length: 5 }, () => ({
        ...run(1, 1, 1, 1, { ...DETECTION, corners: far }),
        ...large,
      })),
      run(1, 1, 1, 1, null),
    ];
    const { deps } = fakes(runs);

    const result = await runPipelineCheck(deps);

    expect(result.detect.correct).toBe(true);
  });

  test("tells that no outline was found when a run has no detection", async () => {
    const { deps } = fakes(Array.from({ length: 6 }, () => run(1, 1, 1, 1, null)));

    const result = await runPipelineCheck(deps);

    expect(result.detect).toMatchObject({ found: false, correct: false });
    expect(result.pass).toBe(false);
  });

  test("resizes the test photo 5 times to a 400-pixel thumbnail and gives the median and maximum time", async () => {
    const { deps } = fakes(pageRuns(), [
      { ...THUMBNAIL, totalMs: 30 },
      { ...THUMBNAIL, totalMs: 50.04 },
      { ...THUMBNAIL, totalMs: 40 },
      { ...THUMBNAIL, totalMs: 20 },
      { ...THUMBNAIL, totalMs: 90 },
    ]);

    const { thumbnail } = await runPipelineCheck(deps);

    expect(thumbnail).toEqual({
      time: { label: "Thumbnail", medianMs: 40, maxMs: 90 },
      maxEdge: 400,
      width: 400,
      height: 300,
      imageUri: "file:///cache/pipeline-check-thumbnail.jpg",
    });
  });

  test("passes the orientation check when the photo with EXIF orientation 6 gives the same upright sizes", async () => {
    const { deps } = fakes(pageRuns());

    const { orientation } = await runPipelineCheck(deps);

    expect(orientation).toEqual({
      exifOrientation: 6,
      pass: true,
      sourceWidth: 4032,
      sourceHeight: 3024,
      width: 3181,
      height: 2634,
      imageUri: "file:///cache/pipeline-check-turned-output.jpg",
    });
  });

  test("fails the orientation check when the photo with EXIF orientation 6 is not upright", async () => {
    const { deps } = fakes(pageRuns({ sourceWidth: 3024, sourceHeight: 4032 }));

    const result = await runPipelineCheck(deps);

    expect(result.orientation.pass).toBe(false);
    // The time gate does not change.
    expect(result.pass).toBe(true);
  });

  test("removes the photo when a run fails", async () => {
    const { calls, deps } = fakes([run(1, 1, 1, 1)]);

    const failure = await runPipelineCheck(deps).catch((error: unknown) => error);

    expect(failure).toEqual(new Error("No more runs."));
    expect(calls.slice(-2)).toEqual([
      "remove pipeline-check-input.jpg",
      "remove pipeline-check-crop-display.jpg",
    ]);
  });

  test("removes the photo when a resize fails", async () => {
    const { calls, deps } = fakes(pageRuns(), []);

    const failure = await runPipelineCheck(deps).catch((error: unknown) => error);

    expect(failure).toEqual(new Error("No more resizes."));
    expect(calls.slice(-2)).toEqual([
      "remove pipeline-check-input.jpg",
      "remove pipeline-check-crop-display.jpg",
    ]);
  });

  test("rejects and removes the photo when the photo cannot be written", async () => {
    const { calls, deps } = fakes([]);
    const writeFailure = new Error("Cannot write the file /cache/pipeline-check-input.jpg.");
    const pipeline: ImagePipeline = {
      ...deps.pipeline,
      writeTestPhoto: async () => {
        throw writeFailure;
      },
    };

    const failure = await runPipelineCheck({ ...deps, pipeline }).catch((error: unknown) => error);

    expect(failure).toBe(writeFailure);
    expect(calls).toEqual([
      "remove pipeline-check-input.jpg",
      "remove pipeline-check-output.jpg",
      "remove pipeline-check-thumbnail.jpg",
      "remove pipeline-check-turned-output.jpg",
      "remove pipeline-check-crop-display.jpg",
      "remove pipeline-check-input.jpg",
      "remove pipeline-check-crop-display.jpg",
    ]);
  });
});

describe("runPipelineCheck: crop data", () => {
  test("passes when the crop data of the two photos agree with the test page", async () => {
    const { deps } = fakes(pageRuns());

    const { crop, pass } = await runPipelineCheck(deps);

    expect(crop).toMatchObject({
      displayEdge: 2048,
      sourceWidth: 4032,
      sourceHeight: 3024,
      displayWidth: 2048,
      displayHeight: 1536,
      segments: 4,
      sidesCovered: 4,
      outlineFound: true,
      outlineCorrect: true,
      turned: { sourceWidth: 4032, sourceHeight: 3024, outlineCorrect: true },
      pass: true,
    });
    expect(crop.time.label).toBe("Crop data");
    expect(crop.time.medianMs).toBeGreaterThanOrEqual(0);
    expect(crop.time.maxMs).toBeGreaterThanOrEqual(crop.time.medianMs);
    expect(pass).toBe(true);
  });

  test("counts a side with a segment that is 20 pixels or less from it", async () => {
    const segments = [
      onSide(CORNERS.topLeft, CORNERS.topRight, 19),
      ...CROP_AID.segments.slice(1),
      // Near the line of the top side, but past its end: it covers no side.
      { start: { x: 3700, y: 352 }, end: { x: 3900, y: 356 } },
    ];
    const { deps } = fakes(pageRuns(), undefined, crops({ segments }));

    const { crop } = await runPipelineCheck(deps);

    expect(crop).toMatchObject({ segments: 5, sidesCovered: 4, pass: true });
  });

  test("fails when a side of the test page has no segment near it", async () => {
    const segments = [onSide(CORNERS.topLeft, CORNERS.topRight, 25), ...CROP_AID.segments.slice(1)];
    const { deps } = fakes(pageRuns(), undefined, crops({ segments }));

    const result = await runPipelineCheck(deps);

    expect(result.crop).toMatchObject({ sidesCovered: 3, pass: false });
    // The M0 gate does not change.
    expect(result.pass).toBe(true);
  });

  test("fails when the source size differs from the size of the page run", async () => {
    const swapped = { sourceWidth: 3024, sourceHeight: 4032 };
    const upright = fakes(pageRuns(), undefined, crops(swapped));
    expect((await runPipelineCheck(upright.deps)).crop.pass).toBe(false);

    const turned = fakes(pageRuns(), undefined, crops({}, swapped));
    const { crop } = await runPipelineCheck(turned.deps);
    expect(crop.turned).toMatchObject({ sourceWidth: 3024, sourceHeight: 4032 });
    expect(crop.pass).toBe(false);
  });

  test("fails when the display copy is larger than 2,048 pixels or has another shape", async () => {
    const large = fakes(pageRuns(), undefined, crops({ displayWidth: 2049, displayHeight: 1537 }));
    expect((await runPipelineCheck(large.deps)).crop.pass).toBe(false);

    // 1,536 pixels is the height for a width of 2,048: 1 pixel more is accepted, 2 are not.
    const near = fakes(pageRuns(), undefined, crops({ displayHeight: 1537 }));
    expect((await runPipelineCheck(near.deps)).crop.pass).toBe(true);
    const far = fakes(pageRuns(), undefined, crops({ displayHeight: 1538 }));
    expect((await runPipelineCheck(far.deps)).crop.pass).toBe(false);
  });

  test("fails when the outline of a photo is not found or is wrong", async () => {
    const missing = fakes(pageRuns(), undefined, crops({ outline: null }));
    expect((await runPipelineCheck(missing.deps)).crop).toMatchObject({
      outlineFound: false,
      outlineCorrect: false,
      pass: false,
    });

    const wrong = { ...CORNERS, topLeft: { x: CORNERS.topLeft.x + 25, y: CORNERS.topLeft.y } };
    const turned = fakes(pageRuns(), undefined, crops({}, { outline: wrong }));
    const { crop } = await runPipelineCheck(turned.deps);
    expect(crop).toMatchObject({ outlineCorrect: true, turned: { outlineCorrect: false } });
    expect(crop.pass).toBe(false);
  });

  test("removes the photo and the display copy when the crop data fail", async () => {
    const { calls, deps } = fakes(pageRuns(), undefined, []);

    const failure = await runPipelineCheck(deps).catch((error: unknown) => error);

    expect(failure).toEqual(new Error("No more crop data."));
    expect(calls.slice(-2)).toEqual([
      "remove pipeline-check-input.jpg",
      "remove pipeline-check-crop-display.jpg",
    ]);
  });
});

describe("removePipelineCheckFiles", () => {
  test("removes the photo, the pages, the thumbnail and the display copy", async () => {
    const { calls, deps } = fakes([]);

    await removePipelineCheckFiles(deps.files);

    expect(calls).toEqual([
      "remove pipeline-check-input.jpg",
      "remove pipeline-check-output.jpg",
      "remove pipeline-check-thumbnail.jpg",
      "remove pipeline-check-turned-output.jpg",
      "remove pipeline-check-crop-display.jpg",
    ]);
  });
});
