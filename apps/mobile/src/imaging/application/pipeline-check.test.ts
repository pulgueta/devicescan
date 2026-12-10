import { describe, expect, test } from "bun:test";

import { removePipelineCheckFiles, runPipelineCheck } from "./pipeline-check";
import type {
  DetectRun,
  ImagePipeline,
  PipelineRun,
  Quad,
  ResizeRun,
  TemporaryFiles,
} from "./ports";

const CORNERS: Quad = {
  topLeft: { x: 1, y: 2 },
  topRight: { x: 3, y: 4 },
  bottomRight: { x: 5, y: 6 },
  bottomLeft: { x: 7, y: 8 },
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
  return { decodeMs, perspectiveMs, enhanceMs, encodeMs, ...SIZES, detect };
}

const THUMBNAIL: ResizeRun = { width: 400, height: 300, totalMs: 40 };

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
) {
  const calls: string[] = [];
  const pipeline: ImagePipeline = {
    writeTestPhoto: async (path, orientation) => {
      calls.push(`write ${path} ${orientation}`);
      return CORNERS;
    },
    process: async (inputPath, corners, outputPath) => {
      calls.push(`process ${inputPath} ${outputPath} ${JSON.stringify(corners)}`);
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
    expect(calls).toEqual([
      "remove pipeline-check-input.jpg",
      "remove pipeline-check-output.jpg",
      "remove pipeline-check-thumbnail.jpg",
      "remove pipeline-check-turned-output.jpg",
      `write ${input} 1`,
      // The path of the import: one call that finds the outline and makes the page.
      ...Array.from({ length: 5 }, () => `process ${input} ${output} null`),
      ...Array.from({ length: 5 }, () => `resize ${input} ${thumbnail} 400`),
      `write ${input} 6`,
      // The corners that the last run used, so that the two pages can have the same size.
      `process ${input} ${turnedOutput} ${JSON.stringify(CORNERS)}`,
      "remove pipeline-check-input.jpg",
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
      `process /cache/pipeline-check-input.jpg /cache/pipeline-check-turned-output.jpg ${JSON.stringify(fullPhoto)}`,
    );
  });

  test("accepts an outline with each corner 20 pixels or less from the corner of the 12-megapixel test photo", async () => {
    const near = { ...CORNERS, bottomRight: { x: 5 + 12, y: 6 + 16 } };
    const { deps } = fakes(pageRuns({}, { ...DETECTION, corners: near }));

    const result = await runPipelineCheck(deps);

    expect(result.detect).toMatchObject({ found: true, correct: true });
    expect(result.pass).toBe(true);
  });

  test("tells that the outline is wrong when a corner is more than 20 pixels from the corner of the test photo", async () => {
    const far = { ...CORNERS, topLeft: { x: 1 + 15, y: 2 + 15 } };
    const { deps } = fakes(pageRuns({}, { ...DETECTION, corners: far }));

    const result = await runPipelineCheck(deps);

    expect(result.detect).toMatchObject({ found: true, correct: false });
    expect(result.pass).toBe(false);
  });

  test("scales the 20 pixels with the size of the test photo", async () => {
    // A photo with two times the width and the height of a 12-megapixel photo: 40 pixels.
    const large = { sourceWidth: 8064, sourceHeight: 6048 };
    const far = { ...CORNERS, topLeft: { x: 1 + 21, y: 2 + 21 } };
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
    expect(calls.at(-1)).toBe("remove pipeline-check-input.jpg");
  });

  test("removes the photo when a resize fails", async () => {
    const { calls, deps } = fakes(pageRuns(), []);

    const failure = await runPipelineCheck(deps).catch((error: unknown) => error);

    expect(failure).toEqual(new Error("No more resizes."));
    expect(calls.at(-1)).toBe("remove pipeline-check-input.jpg");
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
      "remove pipeline-check-input.jpg",
    ]);
  });
});

describe("removePipelineCheckFiles", () => {
  test("removes the photo, the pages and the thumbnail", async () => {
    const { calls, deps } = fakes([]);

    await removePipelineCheckFiles(deps.files);

    expect(calls).toEqual([
      "remove pipeline-check-input.jpg",
      "remove pipeline-check-output.jpg",
      "remove pipeline-check-thumbnail.jpg",
      "remove pipeline-check-turned-output.jpg",
    ]);
  });
});
