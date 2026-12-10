import { describe, expect, test } from "bun:test";

import type { Photo } from "./annotations";
import { outlineLines, parseDetectorOutput, summarizeOutlines } from "./detector";

function photo(path: string, corners: Photo["corners"]): Photo {
  return { path, categories: ["plain"], width: 100, height: 100, corners, source: "test" };
}

const page: Photo["corners"] = [
  [20, 20],
  [80, 20],
  [80, 80],
  [20, 80],
];
const photos = [photo("a.jpg", page), photo("b.jpg", page), photo("c.jpg", page)];

function line(path: string, corners: unknown, ms = 1): string {
  return JSON.stringify({ path, corners, confidence: 0.9, ms });
}

describe("parseDetectorOutput", () => {
  test("gives the corners or null, and the time of each photo", () => {
    const output = [
      line("a.jpg", page, 3),
      line("b.jpg", null, 5),
      line("c.jpg", [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ]),
      "",
    ].join("\n");

    const run = parseDetectorOutput(output, photos);

    expect(run.predictions.get("a.jpg")).toEqual(page);
    expect(run.predictions.get("b.jpg")).toBeNull();
    expect(run.predictions.get("c.jpg")?.[2]).toEqual([100, 100]);
    expect(run.times.get("a.jpg")).toBe(3);
    expect(run.times.get("b.jpg")).toBe(5);
  });

  test("refuses a line that the detector could not read", () => {
    const output = [
      line("a.jpg", page),
      JSON.stringify({ path: "b.jpg", error: "Cannot open the file b.jpg." }),
      line("c.jpg", page),
    ].join("\n");

    expect(() => parseDetectorOutput(output, photos)).toThrow(
      'The detector could not read "b.jpg": Cannot open the file b.jpg.',
    );
  });

  test("refuses output that is not one JSON object for each line", () => {
    expect(() => parseDetectorOutput("not json", photos)).toThrow(
      'The detector output has a line that is not JSON: "not json".',
    );
    expect(() => parseDetectorOutput(line("a.jpg", [[1, 2]]), photos)).toThrow(
      'The detector output for "a.jpg" must have 4 corners [x, y] or null, and a time in milliseconds.',
    );
    expect(() => parseDetectorOutput(line("a.jpg", page, Number.NaN), photos)).toThrow(
      'The detector output for "a.jpg" must have 4 corners [x, y] or null, and a time in milliseconds.',
    );
  });

  test("refuses a missing, an unknown or a repeated photo", () => {
    const all = [line("a.jpg", page), line("b.jpg", page), line("c.jpg", page)];

    expect(() => parseDetectorOutput(all.slice(0, 2).join("\n"), photos)).toThrow(
      'The detector output has no line for "c.jpg".',
    );
    expect(() => parseDetectorOutput([...all, line("d.jpg", page)].join("\n"), photos)).toThrow(
      'The detector output has "d.jpg", which is not a photo of the test set.',
    );
    expect(() => parseDetectorOutput([...all, line("a.jpg", page)].join("\n"), photos)).toThrow(
      'The detector output has "a.jpg" two times.',
    );
  });
});

describe("summarizeOutlines", () => {
  const run = parseDetectorOutput(
    [
      line("a.jpg", page, 2),
      line("b.jpg", null, 8),
      // A wrong outline: the IoU with the page is 0.25.
      line(
        "c.jpg",
        [
          [20, 20],
          [50, 20],
          [50, 50],
          [20, 50],
        ],
        4,
      ),
    ].join("\n"),
    photos,
  );
  const summary = summarizeOutlines(photos, run);

  test("counts the photos with no outline and with a wrong outline", () => {
    expect(summary.photos).toBe(3);
    expect(summary.notFound).toBe(1);
    expect(summary.wrong).toBe(1);
  });

  test("gives the figure when the app keeps the full photo for a photo with no outline", () => {
    // (1 + 0.36 + 0.25) / 3: the full photo has an IoU of 0.36 with the page.
    expect(summary.fullPhotoPercent).toBe(53.7);
  });

  test("gives the median and the maximum time", () => {
    expect(summary.medianMs).toBe(4);
    expect(summary.maxMs).toBe(8);
  });

  test("gives the lines of the report", () => {
    expect(outlineLines(summary)).toEqual([
      "no outline        1 photos  (33.3%)",
      "wrong outline     1 photos  (33.3%, an outline with IoU below 0.9)",
      "app figure       53.7%  (the full photo when there is no outline)",
      "time              median 4.0 ms, maximum 8.0 ms (decode and detection on this computer)",
    ]);
  });

  test("gives the mean of the two middle times for an even count of photos", () => {
    const times = new Map([
      ["a.jpg", 2],
      ["b.jpg", 8],
      ["c.jpg", 4],
      ["d.jpg", 6],
    ]);
    expect(summarizeOutlines([], { predictions: new Map(), times }).medianMs).toBe(5);
  });

  test("gives 0 for an empty set", () => {
    const empty = summarizeOutlines([], parseDetectorOutput("", []));
    expect(empty).toEqual({
      photos: 0,
      notFound: 0,
      wrong: 0,
      fullPhotoPercent: 0,
      medianMs: 0,
      maxMs: 0,
    });
  });
});
