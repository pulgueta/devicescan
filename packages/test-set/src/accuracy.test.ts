import { describe, expect, test } from "bun:test";

import { reportLines, summarize } from "./accuracy";

describe("summarize", () => {
  const result = summarize([
    { categories: ["plain"], iou: 1 },
    { categories: ["plain", "shadow"], iou: 0.5 },
    { categories: ["receipt"], iou: 0.8 },
  ]);

  test("gives the mean IoU of the set as a percentage with one decimal place", () => {
    expect(result.photos).toBe(3);
    expect(result.meanIou).toBeCloseTo(2.3 / 3, 12);
    expect(result.percent).toBe(76.7);
  });

  test("gives the mean IoU of each category, and a photo counts in each of its categories", () => {
    expect(result.categories).toEqual({
      plain: { photos: 2, meanIou: 0.75, percent: 75 },
      shadow: { photos: 1, meanIou: 0.5, percent: 50 },
      receipt: { photos: 1, meanIou: 0.8, percent: 80 },
    });
  });

  test("counts the photos with an IoU below 0.9", () => {
    expect(result.belowThreshold).toBe(2);
  });

  test("gives 0 for an empty list", () => {
    expect(summarize([])).toEqual({
      photos: 0,
      meanIou: 0,
      percent: 0,
      belowThreshold: 0,
      categories: {},
    });
  });
});

describe("reportLines", () => {
  test("gives one line for each category in the given order, then the line for all photos", () => {
    const result = summarize([
      { categories: ["receipt"], iou: 0.8 },
      { categories: ["plain", "shadow"], iou: 0.5 },
    ]);

    expect(reportLines(result, ["plain", "book", "receipt", "shadow"])).toEqual([
      "plain         1 photos  50.0%",
      "book          0 photos",
      "receipt       1 photos  80.0%",
      "shadow        1 photos  50.0%",
      "all           2 photos  65.0%  (2 photos with IoU below 0.9)",
    ]);
  });
});
