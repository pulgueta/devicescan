import { describe, expect, test } from "bun:test";

import { iou } from "./quad";
import type { Quad } from "./quad";

const square: Quad = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];

describe("iou", () => {
  test("gives 1 for identical quadrilaterals", () => {
    expect(iou(square, square)).toBe(1);
  });

  test("gives 0 when the quadrilaterals do not overlap", () => {
    const apart: Quad = [
      [20, 0],
      [30, 0],
      [30, 10],
      [20, 10],
    ];

    expect(iou(apart, square)).toBe(0);
  });

  test("gives the exact value for a partial overlap", () => {
    const shifted: Quad = [
      [5, 0],
      [15, 0],
      [15, 10],
      [5, 10],
    ];

    // Intersection 50, union 150.
    expect(iou(shifted, square)).toBeCloseTo(1 / 3, 12);
  });

  test("gives the exact value for a diamond in a square", () => {
    const marked: Quad = [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
    ];
    const diamond: Quad = [
      [1, 0],
      [2, 1],
      [1, 2],
      [0, 1],
    ];

    // Intersection 2 (the diamond), union 4 (the square).
    expect(iou(diamond, marked)).toBeCloseTo(0.5, 12);
  });

  test("gives the same value when the detected corners start at a different corner", () => {
    const detected: Quad = [
      [2, 1],
      [12, 3],
      [11, 12],
      [1, 11],
    ];
    const rotated: Quad = [detected[2], detected[3], detected[0], detected[1]];

    expect(iou(rotated, square)).toBeCloseTo(iou(detected, square), 12);
  });

  test("gives the same value when the detected corners go counterclockwise", () => {
    const detected: Quad = [
      [2, 1],
      [12, 3],
      [11, 12],
      [1, 11],
    ];
    const reversed: Quad = [detected[3], detected[2], detected[1], detected[0]];

    expect(iou(reversed, square)).toBeCloseTo(iou(detected, square), 12);
  });

  test("gives 0 for an absent detection", () => {
    expect(iou(null, square)).toBe(0);
  });

  test("gives 0 for a detection that is not a convex quadrilateral", () => {
    const crossed: Quad = [
      [0, 0],
      [10, 10],
      [10, 0],
      [0, 10],
    ];

    expect(iou(crossed, square)).toBe(0);
  });
});
