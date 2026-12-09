/**
 * Measures the edge accuracy on the test set.
 *
 *   bun run accuracy [--predictions <file>] [--minimum <percent>]
 *
 * Without --predictions, the baseline detector gives the full image frame for each photo.
 * Exit code 0: the run is complete. Exit code 1: an input file or an option is incorrect,
 * or the accuracy is lower than --minimum.
 */
import { join } from "node:path";
import { parseArgs } from "node:util";

import { summarize, weakIou } from "./accuracy";
import { readAnnotations, readPredictions } from "./annotations";
import type { Photo, Predictions } from "./annotations";
import { iou } from "./quad";

const annotationFile = join(import.meta.dir, "..", "annotations.json");

function fail(error: unknown): never {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

let options: { predictions?: string; minimum?: string };
try {
  options = parseArgs({
    options: { predictions: { type: "string" }, minimum: { type: "string" } },
  }).values;
} catch (error) {
  fail(error);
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

let photos: Photo[];
let predictions: Predictions;
try {
  photos = await readAnnotations(annotationFile);
  predictions =
    options.predictions === undefined
      ? baseline(photos)
      : await readPredictions(options.predictions, photos);
} catch (error) {
  fail(error);
}

const result = summarize(
  photos.map((photo) => ({
    category: photo.category,
    iou: iou(predictions.get(photo.path) ?? null, photo.corners),
  })),
);

const detector = options.predictions ?? "baseline (full image frame)";
console.log(`Detector: ${detector}`);
for (const [category, figure] of Object.entries(result.categories)) {
  console.log(
    `${category.padEnd(10)} ${String(figure.photos).padStart(4)} photos  ${figure.percent.toFixed(1)}%`,
  );
}
console.log(
  `${"all".padEnd(10)} ${String(result.photos).padStart(4)} photos  ${result.percent.toFixed(1)}%  (${result.belowThreshold} photos with IoU below ${weakIou})`,
);
console.log(`ACCURACY ${JSON.stringify(result)}`);

if (minimum !== undefined && result.percent < minimum) {
  fail(`The accuracy ${result.percent.toFixed(1)}% is lower than the minimum ${minimum}%.`);
}
