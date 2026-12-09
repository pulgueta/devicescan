import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readAnnotations, readPredictions } from "./annotations";

let folder = "";

const photo = {
  path: "photo.jpg",
  category: "plain",
  width: 100,
  height: 80,
  corners: [
    [10, 10],
    [90, 12],
    [88, 70],
    [12, 68],
  ],
  source: "test",
};

async function errorOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function write(name: string, value: unknown): Promise<string> {
  const file = join(folder, name);
  await writeFile(file, JSON.stringify(value));
  return file;
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "test-set-"));
  await writeFile(join(folder, "photo.jpg"), "");
});

afterAll(async () => {
  await rm(folder, { recursive: true });
});

describe("readAnnotations", () => {
  test("reads a correct file", async () => {
    const photos = await readAnnotations(await write("ok.json", [photo]));

    expect(photos).toEqual([
      {
        ...photo,
        category: "plain",
        corners: [
          [10, 10],
          [90, 12],
          [88, 70],
          [12, 68],
        ],
      },
    ]);
  });

  test("rejects a file that is not a list", async () => {
    const file = await write("shape.json", { photos: [] });

    expect(await errorOf(readAnnotations(file))).toContain("must contain a list of photos");
  });

  test("rejects an unknown category", async () => {
    const file = await write("category.json", [{ ...photo, category: "letter" }]);

    expect(await errorOf(readAnnotations(file))).toContain("the category must be one of");
  });

  test("rejects a missing photo file", async () => {
    const file = await write("missing.json", [{ ...photo, path: "other.jpg" }]);

    expect(await errorOf(readAnnotations(file))).toContain(
      'the photo file "other.jpg" does not exist',
    );
  });

  test("rejects a corner outside the image", async () => {
    const corners = [photo.corners[0], [101, 12], photo.corners[2], photo.corners[3]];
    const file = await write("outside.json", [{ ...photo, corners }]);

    expect(await errorOf(readAnnotations(file))).toContain("corner 2 is outside the image");
  });

  test("rejects corners in counterclockwise order", async () => {
    const corners = photo.corners.toReversed();
    const file = await write("order.json", [{ ...photo, corners }]);

    expect(await errorOf(readAnnotations(file))).toContain(
      "not a convex quadrilateral in clockwise order",
    );
  });

  test("rejects a first corner that is not the top-left corner", async () => {
    const corners = [photo.corners[1], photo.corners[2], photo.corners[3], photo.corners[0]];
    const file = await write("start.json", [{ ...photo, corners }]);

    expect(await errorOf(readAnnotations(file))).toContain(
      "the first corner must be the top-left corner",
    );
  });
});

describe("readPredictions", () => {
  test("reads corners and null", async () => {
    const photos = await readAnnotations(await write("two.json", [photo]));
    const predictions = await readPredictions(
      await write("predictions.json", { "photo.jpg": null }),
      photos,
    );

    expect(predictions.get("photo.jpg")).toBeNull();
  });

  test("rejects a file without a value for each photo", async () => {
    const photos = await readAnnotations(await write("three.json", [photo]));
    const file = await write("empty-predictions.json", {});

    expect(await errorOf(readPredictions(file, photos))).toContain(
      'there is no value for "photo.jpg"',
    );
  });
});

describe("annotations.json", () => {
  test("is a correct annotation file", async () => {
    const photos = await readAnnotations(join(import.meta.dir, "..", "annotations.json"));

    expect(photos.length).toBeGreaterThan(0);
  });
});
