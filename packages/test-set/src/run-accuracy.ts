/**
 * Measures the edge accuracy on the test set.
 *
 *   bun src/run-accuracy.ts [--detector <program> | --predictions <file>] [--minimum <percent>]
 *
 * --detector runs a detector program on the photos (refer to `parseDetectorOutput`), and the report
 * also gives the photos with no outline, the wrong outlines and the times. Without --detector and
 * --predictions, the baseline detector gives the full image frame for each photo.
 * Exit code 0: the run is complete. Exit code 1: an input file, an option or the detector output is
 * incorrect, or the accuracy is lower than --minimum.
 */
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { reportLines, summarize } from "./accuracy";
import { categories, readAnnotations, readPredictions } from "./annotations";
import type { Photo, Predictions } from "./annotations";
import { outlineLines, parseDetectorOutput, summarizeOutlines } from "./detector";
import type { DetectorRun } from "./detector";
import { iou } from "./quad";

const annotationFile = join(import.meta.dir, "..", "annotations.json");

function fail(error: unknown): never {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

let options: { detector?: string; predictions?: string; minimum?: string };
try {
  options = parseArgs({
    options: {
      detector: { type: "string" },
      predictions: { type: "string" },
      minimum: { type: "string" },
    },
  }).values;
} catch (error) {
  fail(error);
}
if (options.detector !== undefined && options.predictions !== undefined) {
  fail("Give --detector or --predictions, not the two.");
}

const minimum = options.minimum === undefined ? undefined : Number(options.minimum);
if (minimum !== undefined && !Number.isFinite(minimum)) {
  fail(`--minimum must be a number. The value is "${options.minimum}".`);
}

/** The baseline detector: the full image frame of each photo. */
function baseline(photos: readonly Photo[]): Predictions {
  return new Map(
    photos.map((photo) => [
      photo.path,
      [
        [0, 0],
        [photo.width, 0],
        [photo.width, photo.height],
        [0, photo.height],
      ],
    ]),
  );
}

/** Runs the detector program with the photo paths, in the folder of the annotation file. */
async function runDetector(program: string, photos: readonly Photo[]): Promise<DetectorRun> {
  const child = Bun.spawn([resolve(program), ...photos.map((photo) => photo.path)], {
    cwd: dirname(annotationFile),
    stdout: "pipe",
    stderr: "inherit",
  });
  const [output, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  // An error line names the photo, thus it gives a better message than the exit code.
  const run = parseDetectorOutput(output, photos);
  if (exitCode !== 0) {
    throw new Error(`The detector ${program} stopped with the exit code ${exitCode}.`);
  }
  return run;
}

let photos: Photo[];
let predictions: Predictions;
let detectorRun: DetectorRun | undefined;
try {
  photos = await readAnnotations(annotationFile);
  if (options.detector !== undefined) {
    detectorRun = await runDetector(options.detector, photos);
    predictions = detectorRun.predictions;
  } else {
    predictions =
      options.predictions === undefined
        ? baseline(photos)
        : await readPredictions(options.predictions, photos);
  }
} catch (error) {
  fail(error);
}

const result = summarize(
  photos.map((photo) => ({
    categories: photo.categories,
    iou: iou(predictions.get(photo.path) ?? null, photo.corners),
  })),
);

const detector = options.detector ?? options.predictions ?? "baseline (full image frame)";
console.log(`Detector: ${detector}`);
for (const line of reportLines(result, categories)) {
  console.log(line);
}
if (detectorRun !== undefined) {
  const outlines = summarizeOutlines(photos, detectorRun);
  for (const line of outlineLines(outlines)) {
    console.log(line);
  }
  console.log(`OUTLINES ${JSON.stringify(outlines)}`);
}
console.log(`ACCURACY ${JSON.stringify(result)}`);

if (minimum !== undefined && result.percent < minimum) {
  fail(`The accuracy ${result.percent.toFixed(1)}% is lower than the minimum ${minimum}%.`);
}
