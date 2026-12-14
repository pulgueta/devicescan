import { describe, expect, test } from "bun:test";

import { exportFileName, isTargetSize, paperSize, pixelLimits } from "./options";

const portrait = { width: 3000, height: 4000 };
const landscape = { width: 4000, height: 3000 };

describe("the page size in points", () => {
  test("A4 and Letter turn with the image", () => {
    expect(paperSize(portrait, "a4")).toEqual({ widthPt: 595.2756, heightPt: 841.8898 });
    expect(paperSize(landscape, "a4")).toEqual({ widthPt: 841.8898, heightPt: 595.2756 });
    expect(paperSize(portrait, "letter")).toEqual({ widthPt: 612, heightPt: 792 });
    expect(paperSize(landscape, "letter")).toEqual({ widthPt: 792, heightPt: 612 });
    expect(paperSize({ width: 1, height: 1 }, "letter")).toEqual({ widthPt: 612, heightPt: 792 });
  });

  test("Fit keeps the aspect of the image and sets the long edge to 297 mm", () => {
    expect(paperSize(portrait, "fit").widthPt).toBeCloseTo(631.41735, 5);
    expect(paperSize(portrait, "fit").heightPt).toBe(841.8898);
    expect(paperSize(landscape, "fit").widthPt).toBe(841.8898);
    expect(paperSize(landscape, "fit").heightPt).toBeCloseTo(631.41735, 5);
  });
});

describe("the pixel limits of the image inside the paper", () => {
  for (const [paper, step, width, height] of [
    ["a4", "medium", 1653, 2204],
    ["a4", "small", 1240, 1653],
    ["letter", "medium", 1650, 2200],
    ["letter", "small", 1237, 1650],
    ["fit", "medium", 1753, 2338],
    ["fit", "small", 1315, 1753],
  ] as const) {
    test(paper + " at " + step + " quality in both directions", () => {
      expect(pixelLimits(portrait, paperSize(portrait, paper), step)).toEqual({ width, height });
      expect(pixelLimits(landscape, paperSize(landscape, paper), step)).toEqual({
        width: height,
        height: width,
      });
    });
  }

  test("a narrow image keeps at least one pixel", () => {
    expect(
      pixelLimits({ width: 1, height: 10000 }, paperSize(portrait, "letter"), "smallest"),
    ).toEqual({ width: 1, height: 1100 });
  });

  test("the same aspect gives the same limits for smaller inputs", () => {
    const small = { width: 531, height: 708 };
    expect(pixelLimits(small, paperSize(small, "letter"), "medium")).toEqual({
      width: 1650,
      height: 2200,
    });
  });
});

test("the file name keeps the title and adds the page number for an image", () => {
  const title = "  Scan 9 Dec 2026, 14:02  ";
  expect(exportFileName(title, "pdf")).toBe("Scan 9 Dec 2026, 14-02.pdf");
  expect(exportFileName(title, "jpeg", 1)).toBe("Scan 9 Dec 2026, 14-02 - 1.jpg");
  expect(exportFileName("50% #2", "png", 3)).toBe("50% #2 - 3.png");
  expect(exportFileName("   ", "pdf")).toBe("Scan.pdf");
});

test("each refused character and each control character gives one hyphen", () => {
  expect(exportFileName('/\\:*?"<>|', "pdf")).toBe("---------.pdf");
  expect(exportFileName("a\u0000\t\n\u001f\u007f\u0085\u009fb", "pdf")).toBe("a-------b.pdf");
});

test("the target is a finite number from 0.1 to 100 MB", () => {
  for (const value of [0.1, 1.5, 100]) expect(isTargetSize(value)).toBe(true);
  for (const value of [0.09, 100.1, Number.NaN, Infinity, "2"])
    expect(isTargetSize(value)).toBe(false);
});
