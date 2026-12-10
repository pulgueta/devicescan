import { weakIou } from "./accuracy";
import { toQuad } from "./annotations";
import type { Photo, Predictions } from "./annotations";
import { iou } from "./quad";
import type { Quad } from "./quad";

/** The output of a detector program: the corners of each photo, and the time of each photo. */
export interface DetectorRun {
  predictions: Predictions;
  /** The time of the decode and the detection of each photo, in milliseconds. */
  times: ReadonlyMap<string, number>;
}

export interface OutlineSummary {
  photos: number;
  /** The count of photos with no outline. */
  notFound: number;
  /** The count of photos with an outline that has an IoU below 0.9. */
  wrong: number;
  /**
   * The mean IoU as a percentage with one decimal place, when the full photo replaces each absent
   * outline. The app does this: with no outline, it keeps the full photo.
   */
  fullPhotoPercent: number;
  medianMs: number;
  maxMs: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads the output of a detector program: one JSON object for each photo, on one line, with the
 * fields `path`, `corners` (4 pairs [x, y] or null) and `ms`, or the fields `path` and `error`.
 * Throws an error when a line is not correct, when the detector could not read a photo, or when the
 * output does not have exactly one line for each photo.
 */
export function parseDetectorOutput(output: string, photos: readonly Photo[]): DetectorRun {
  const known = new Set(photos.map((photo) => photo.path));
  const predictions = new Map<string, Quad | null>();
  const times = new Map<string, number>();
  for (const text of output.split("\n")) {
    if (text.trim() === "") continue;
    let entry: unknown;
    try {
      entry = JSON.parse(text);
    } catch {
      throw new Error(`The detector output has a line that is not JSON: "${text}".`);
    }
    const path = isRecord(entry) ? entry["path"] : undefined;
    if (!isRecord(entry) || typeof path !== "string") {
      throw new Error(`The detector output has a line with no path: "${text}".`);
    }
    if (typeof entry["error"] === "string") {
      throw new Error(`The detector could not read "${path}": ${entry["error"]}`);
    }
    if (!known.has(path)) {
      throw new Error(`The detector output has "${path}", which is not a photo of the test set.`);
    }
    if (predictions.has(path)) {
      throw new Error(`The detector output has "${path}" two times.`);
    }
    const corners = entry["corners"] === null ? null : toQuad(entry["corners"]);
    const ms = entry["ms"];
    if (corners === undefined || typeof ms !== "number" || !Number.isFinite(ms)) {
      throw new Error(
        `The detector output for "${path}" must have 4 corners [x, y] or null, and a time in milliseconds.`,
      );
    }
    predictions.set(path, corners);
    times.set(path, ms);
  }
  const missing = photos.find((photo) => !predictions.has(photo.path));
  if (missing !== undefined) {
    throw new Error(`The detector output has no line for "${missing.path}".`);
  }
  return { predictions, times };
}

function fullPhoto(photo: Photo): Quad {
  return [
    [0, 0],
    [photo.width, 0],
    [photo.width, photo.height],
    [0, photo.height],
  ];
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return 0;
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/** Counts the absent and the wrong outlines, and gives the app figure and the times. */
export function summarizeOutlines(photos: readonly Photo[], run: DetectorRun): OutlineSummary {
  let notFound = 0;
  let wrong = 0;
  let sum = 0;
  for (const photo of photos) {
    const corners = run.predictions.get(photo.path) ?? null;
    const score = iou(corners ?? fullPhoto(photo), photo.corners);
    if (corners === null) notFound++;
    else if (score < weakIou) wrong++;
    sum += score;
  }
  const times = [...run.times.values()];
  const meanIou = photos.length === 0 ? 0 : sum / photos.length;
  return {
    photos: photos.length,
    notFound,
    wrong,
    fullPhotoPercent: Math.round(meanIou * 1000) / 10,
    medianMs: median(times),
    maxMs: times.length === 0 ? 0 : Math.max(...times),
  };
}

function share(count: number, photos: number): string {
  return `${(photos === 0 ? 0 : (count / photos) * 100).toFixed(1)}%`;
}

/** Gives the lines of the report for the outlines and the times. */
export function outlineLines(summary: OutlineSummary): string[] {
  const { photos, notFound, wrong } = summary;
  return [
    `no outline    ${String(notFound).padStart(5)} photos  (${share(notFound, photos)})`,
    `wrong outline ${String(wrong).padStart(5)} photos  (${share(wrong, photos)}, an outline with IoU below ${weakIou})`,
    `app figure       ${summary.fullPhotoPercent.toFixed(1)}%  (the full photo when there is no outline)`,
    `time              median ${summary.medianMs.toFixed(1)} ms, maximum ${summary.maxMs.toFixed(1)} ms (decode and detection on this computer)`,
  ];
}
