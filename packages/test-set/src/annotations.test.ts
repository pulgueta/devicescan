import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readAnnotations, readLabels, readPredictions } from "./annotations";

let folder = "";

const photo = {
  path: "photo.jpg",
  categories: ["plain"],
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
    const photos = await readAnnotations(
      await write("ok.json", [{ ...photo, categories: ["book", "shadow"] }]),
    );

    expect(photos).toEqual([
      {
        ...photo,
        categories: ["book", "shadow"],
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

  test("rejects a photo without a list of categories", async () => {
    const file = await write("no-list.json", [{ ...photo, categories: "plain" }]);

    expect(await errorOf(readAnnotations(file))).toContain(
      "the categories must be a list with one or more values",
    );
  });

  test("rejects an empty list of categories", async () => {
    const file = await write("empty.json", [{ ...photo, categories: [] }]);

    expect(await errorOf(readAnnotations(file))).toContain(
      "the categories must be a list with one or more values",
    );
  });

  test("rejects an unknown category", async () => {
    const file = await write("category.json", [{ ...photo, categories: ["plain", "letter"] }]);

    expect(await errorOf(readAnnotations(file))).toContain(
      'the category "letter" is not one of: plain, shadow, book, receipt, low-light, other',
    );
  });

  test("rejects a category that occurs two times", async () => {
    const file = await write("duplicate.json", [{ ...photo, categories: ["book", "book"] }]);

    expect(await errorOf(readAnnotations(file))).toContain('the category "book" occurs two times');
  });

  test("rejects other together with a different category", async () => {
    const file = await write("other.json", [{ ...photo, categories: ["other", "shadow"] }]);

    expect(await errorOf(readAnnotations(file))).toContain(
      'the category "other" must be the only category',
    );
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

describe("readLabels", () => {
  test("reads the categories of each photo path", async () => {
    const file = await write("labels.json", {
      about: "Test labels.",
      labels: { "a.jpg": ["book", "shadow"], "b.jpg": ["other"] },
    });

    expect(await readLabels(file)).toEqual(
      new Map([
        ["a.jpg", ["book", "shadow"]],
        ["b.jpg", ["other"]],
      ]),
    );
  });

  test("rejects incorrect categories and names the photo", async () => {
    const file = await write("bad-labels.json", {
      about: "Test labels.",
      labels: { "a.jpg": ["other", "book"] },
    });

    expect(await errorOf(readLabels(file))).toContain(
      '"a.jpg": the category "other" must be the only category',
    );
  });

  test("rejects a file without a labels object", async () => {
    const file = await write("no-labels.json", { about: "Test labels." });

    expect(await errorOf(readLabels(file))).toContain("must contain an object");
  });
});

describe("annotations.json", () => {
  const packageFolder = join(import.meta.dir, "..");

  test("is a correct annotation file", async () => {
    const photos = await readAnnotations(join(packageFolder, "annotations.json"));

    expect(photos.length).toBeGreaterThan(0);
  });

  test("has the categories of labels.json, and other for a photo without a label", async () => {
    const photos = await readAnnotations(join(packageFolder, "annotations.json"));
    const labels = await readLabels(join(packageFolder, "labels.json"));

    for (const { path, categories } of photos) {
      expect({ path, categories }).toEqual({ path, categories: labels.get(path) ?? ["other"] });
    }
    expect([...labels.keys()].filter((path) => !photos.some((p) => p.path === path))).toEqual([]);
  });
});
