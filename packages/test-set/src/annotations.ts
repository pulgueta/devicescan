import { dirname, join } from "node:path";

import { isConvexClockwise } from "./quad";
import type { Point, Quad } from "./quad";

export const categories = ["plain", "shadow", "book", "receipt", "low-light", "other"] as const;

export type Category = (typeof categories)[number];

/** One photo of the test set with the marked corners of the page. */
export interface Photo {
  /** The path of the photo file, relative to the folder of the annotation file. */
  path: string;
  category: Category;
  width: number;
  height: number;
  /** Top-left, top-right, bottom-right, bottom-left, in pixels. */
  corners: Quad;
  source: string;
}

/** The detected corners of each photo, or null when the detector found no page. */
export type Predictions = ReadonlyMap<string, Quad | null>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function toPoint(value: unknown): Point | undefined {
  if (!Array.isArray(value) || value.length !== 2) {
    return undefined;
  }
  const [x, y]: unknown[] = value;
  return typeof x === "number" && Number.isFinite(x) && typeof y === "number" && Number.isFinite(y)
    ? [x, y]
    : undefined;
}

function toQuad(value: unknown): Quad | undefined {
  if (!Array.isArray(value) || value.length !== 4) {
    return undefined;
  }
  const [a, b, c, d] = value.map(toPoint);
  return a && b && c && d ? [a, b, c, d] : undefined;
}

async function readJson(file: string): Promise<unknown> {
  try {
    return await Bun.file(file).json();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${file}: cannot read the file as JSON. ${reason}`, { cause: error });
  }
}

/** Gives the photo, or an error message when the entry is not correct. */
function toPhoto(entry: unknown): Photo | string {
  if (!isRecord(entry)) {
    return "the entry must be an object";
  }
  const { path, width, height, source } = entry;
  const category = categories.find((name) => name === entry["category"]);
  const corners = toQuad(entry["corners"]);
  if (typeof path !== "string" || path === "") {
    return "the path must be a text that is not empty";
  }
  if (category === undefined) {
    return `the category must be one of: ${categories.join(", ")}`;
  }
  if (!isPositiveInteger(width) || !isPositiveInteger(height)) {
    return "the width and the height must be positive integers";
  }
  if (typeof source !== "string" || source === "") {
    return "the source must be a text that is not empty";
  }
  if (corners === undefined) {
    return "the corners must be 4 pairs of numbers [x, y]";
  }
  const outside = corners.findIndex(([x, y]) => x < 0 || y < 0 || x > width || y > height);
  if (outside !== -1) {
    return `corner ${outside + 1} is outside the image`;
  }
  if (!isConvexClockwise(corners)) {
    return "the corners are not a convex quadrilateral in clockwise order";
  }
  const first = corners[0][0] + corners[0][1];
  if (corners.some(([x, y]) => x + y < first)) {
    return "the first corner must be the top-left corner (the smallest x + y)";
  }
  return { path, category, width, height, corners, source };
}

/** Reads and validates the annotation file. Throws an error that names the first incorrect photo. */
export async function readAnnotations(file: string): Promise<Photo[]> {
  const data = await readJson(file);
  if (!Array.isArray(data)) {
    throw new Error(`${file}: the file must contain a list of photos.`);
  }
  const photos: Photo[] = [];
  for (const [index, entry] of data.entries()) {
    const photo = toPhoto(entry);
    const label = `${file}: photo ${index + 1}`;
    if (typeof photo === "string") {
      throw new Error(`${label}: ${photo}.`);
    }
    if (photos.some((other) => other.path === photo.path)) {
      throw new Error(`${label} (${photo.path}): the path occurs two times.`);
    }
    photos.push(photo);
  }
  const exists = await Promise.all(
    photos.map((photo) => Bun.file(join(dirname(file), photo.path)).exists()),
  );
  const missing = photos.find((_, index) => !exists[index]);
  if (missing !== undefined) {
    throw new Error(`${file}: the photo file "${missing.path}" does not exist.`);
  }
  return photos;
}

/**
 * Reads a predictions file: an object that maps each photo path to four corners [x, y] or null.
 * The file must give a value for each photo and no other path.
 */
export async function readPredictions(
  file: string,
  photos: readonly Photo[],
): Promise<Predictions> {
  const data = await readJson(file);
  if (!isRecord(data)) {
    throw new Error(
      `${file}: the file must contain an object that maps each photo path to corners.`,
    );
  }
  const known = new Set(photos.map((photo) => photo.path));
  const predictions = new Map<string, Quad | null>();
  for (const [path, value] of Object.entries(data)) {
    if (!known.has(path)) {
      throw new Error(`${file}: "${path}" is not a photo of the test set.`);
    }
    const quad = value === null ? null : toQuad(value);
    if (quad === undefined) {
      throw new Error(`${file}: "${path}" must have 4 pairs of numbers [x, y] or null.`);
    }
    predictions.set(path, quad);
  }
  const missing = photos.find((photo) => !predictions.has(photo.path));
  if (missing !== undefined) {
    throw new Error(`${file}: there is no value for "${missing.path}". Use null for no detection.`);
  }
  return predictions;
}
