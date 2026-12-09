import { describe, expect, test } from "bun:test";

import { removePipelineCheckFiles, runPipelineCheck } from "./pipeline-check";
import type { ImagePipeline, PipelineRun, Quad, TemporaryFiles } from "./ports";

const CORNERS: Quad = {
  topLeft: { x: 1, y: 2 },
  topRight: { x: 3, y: 4 },
  bottomRight: { x: 5, y: 6 },
  bottomLeft: { x: 7, y: 8 },
};

function run(decodeMs: number, perspectiveMs: number, enhanceMs: number, encodeMs: number) {
  return { decodeMs, perspectiveMs, enhanceMs, encodeMs, width: 3181, height: 2634 };
}

function fakes(runs: PipelineRun[]) {
  const calls: string[] = [];
  const pipeline: ImagePipeline = {
    writeTestPhoto: async (path) => {
      calls.push(`write ${path}`);
      return CORNERS;
    },
    process: async (inputPath, corners, outputPath) => {
      calls.push(`process ${inputPath} ${outputPath} ${corners === CORNERS}`);
      const next = runs.shift();
      if (next === undefined) throw new Error("No more runs.");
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
  });

  test("fails when one run takes more than 1,500 ms", async () => {
    const { deps } = fakes([
      run(100, 100, 100, 100),
      run(100, 100, 100, 100),
      run(100, 100, 100, 100),
      run(100, 100, 100, 100),
      run(1000, 300, 100, 101),
    ]);

    const result = await runPipelineCheck(deps);

    expect(result.total).toEqual({ label: "Total", medianMs: 400, maxMs: 1501 });
    expect(result.pass).toBe(false);
  });

  test("passes when the slowest run takes exactly 1,500 ms", async () => {
    const { deps } = fakes(Array.from({ length: 5 }, () => run(600, 400, 200, 300)));

    expect((await runPipelineCheck(deps)).pass).toBe(true);
  });

  test("rounds the times to the nearest 0.1 ms", async () => {
    const { deps } = fakes(Array.from({ length: 5 }, () => run(100.04, 50.06, 30, 80)));

    const result = await runPipelineCheck(deps);

    expect(result.stages[0]).toEqual({ label: "Decode", medianMs: 100, maxMs: 100 });
    expect(result.stages[1]).toEqual({ label: "Perspective", medianMs: 50.1, maxMs: 50.1 });
    expect(result.total.medianMs).toBe(260.1);
  });

  test("writes the photo, uses its corners, and removes the photo but keeps the page to show", async () => {
    const { calls, deps } = fakes(Array.from({ length: 5 }, () => run(1, 1, 1, 1)));

    await runPipelineCheck(deps);

    const input = "/cache/pipeline-check-input.jpg";
    const output = "/cache/pipeline-check-output.jpg";
    expect(calls).toEqual([
      "remove pipeline-check-input.jpg",
      "remove pipeline-check-output.jpg",
      `write ${input}`,
      ...Array.from({ length: 5 }, () => `process ${input} ${output} true`),
      "remove pipeline-check-input.jpg",
    ]);
  });

  test("removes the photo when a run fails", async () => {
    const { calls, deps } = fakes([run(1, 1, 1, 1)]);

    const failure = await runPipelineCheck(deps).catch((error: unknown) => error);

    expect(failure).toEqual(new Error("No more runs."));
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
      "remove pipeline-check-input.jpg",
    ]);
  });
});

describe("removePipelineCheckFiles", () => {
  test("removes the photo and the page", async () => {
    const { calls, deps } = fakes([]);

    await removePipelineCheckFiles(deps.files);

    expect(calls).toEqual(["remove pipeline-check-input.jpg", "remove pipeline-check-output.jpg"]);
  });
});
