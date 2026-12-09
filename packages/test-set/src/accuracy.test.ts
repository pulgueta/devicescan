import { describe, expect, test } from "bun:test";

import { summarize } from "./accuracy";

describe("summarize", () => {
  const result = summarize([
    { category: "plain", iou: 1 },
    { category: "plain", iou: 0.5 },
    { category: "receipt", iou: 0.8 },
  ]);

  test("gives the mean IoU of the set as a percentage with one decimal place", () => {
    expect(result.photos).toBe(3);
    expect(result.meanIou).toBeCloseTo(2.3 / 3, 12);
    expect(result.percent).toBe(76.7);
  });

  test("gives the mean IoU of each category", () => {
    expect(result.categories).toEqual({
      plain: { photos: 2, meanIou: 0.75, percent: 75 },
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
