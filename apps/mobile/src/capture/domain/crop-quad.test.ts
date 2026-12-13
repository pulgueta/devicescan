import { describe, expect, test } from "bun:test";

import {
  cornerAt,
  fullQuad,
  isValidQuad,
  minimumSide,
  moveCorner,
  moveEdge,
  type Quad,
} from "./crop-quad";

const photo = { width: 400, height: 300 };
const minSide = 6;

/** A rectangle in the photo, in the order of the perspective step. */
const box: Quad = {
  topLeft: { x: 100, y: 100 },
  topRight: { x: 300, y: 100 },
  bottomRight: { x: 300, y: 200 },
  bottomLeft: { x: 100, y: 200 },
};

describe("fullQuad and minimumSide", () => {
  test("gives the corners of the full photo, which make a valid quad", () => {
    expect(fullQuad(photo)).toEqual({
      topLeft: { x: 0, y: 0 },
      topRight: { x: 400, y: 0 },
      bottomRight: { x: 400, y: 300 },
      bottomLeft: { x: 0, y: 300 },
    });
    expect(isValidQuad(fullQuad(photo), photo, minimumSide(photo))).toBe(true);
  });

  test("gives 2 % of the short edge as the minimum side", () => {
    expect(minimumSide({ width: 4000, height: 3000 })).toBe(60);
    expect(minimumSide({ width: 1000, height: 3000 })).toBe(20);
  });
});

describe("cornerAt", () => {
  test("gives the corners in the order of the perspective step", () => {
    expect([0, 1, 2, 3].map((index) => cornerAt(box, index))).toEqual([
      box.topLeft,
      box.topRight,
      box.bottomRight,
      box.bottomLeft,
    ]);
  });
});

describe("isValidQuad", () => {
  test("accepts a convex quad, clockwise on the screen, in the photo", () => {
    expect(isValidQuad(box, photo, minSide)).toBe(true);
  });

  test("refuses a corner outside the photo", () => {
    expect(isValidQuad({ ...box, topLeft: { x: -1, y: 100 } }, photo, minSide)).toBe(false);
    expect(isValidQuad({ ...box, bottomRight: { x: 300, y: 301 } }, photo, minSide)).toBe(false);
  });

  test("refuses the mirrored order", () => {
    const mirrored = {
      topLeft: box.topLeft,
      topRight: box.bottomLeft,
      bottomRight: box.bottomRight,
      bottomLeft: box.topRight,
    };
    expect(isValidQuad(mirrored, photo, minSide)).toBe(false);
  });

  test("refuses a concave, a crossed and a straight corner", () => {
    expect(isValidQuad({ ...box, bottomRight: { x: 150, y: 150 } }, photo, minSide)).toBe(false);
    expect(
      isValidQuad({ ...box, topRight: box.bottomRight, bottomRight: box.topRight }, photo, minSide),
    ).toBe(false);
    // The top-right corner on the line from the top-left to the bottom-right corner.
    expect(isValidQuad({ ...box, topRight: { x: 200, y: 150 } }, photo, minSide)).toBe(false);
  });

  test("refuses a side shorter than the minimum side", () => {
    const narrow = { ...box, topRight: { x: 105, y: 100 }, bottomRight: { x: 105, y: 200 } };
    expect(isValidQuad(narrow, photo, minSide)).toBe(false);
    expect(isValidQuad(narrow, photo, 5)).toBe(true);
  });

  test("refuses a corner that is not a number", () => {
    expect(isValidQuad({ ...box, topLeft: { x: Number.NaN, y: 100 } }, photo, minSide)).toBe(false);
  });
});

describe("moveCorner", () => {
  test("moves the corner to the new position", () => {
    expect(moveCorner(box, 2, { x: 320, y: 230 }, photo, minSide)).toEqual({
      ...box,
      bottomRight: { x: 320, y: 230 },
    });
  });

  test("keeps a corner that goes out of the photo at the edge of the photo", () => {
    expect(moveCorner(box, 0, { x: -40, y: -10 }, photo, minSide)).toEqual({
      ...box,
      topLeft: { x: 0, y: 0 },
    });
    expect(moveCorner(box, 2, { x: 450, y: 350 }, photo, minSide)).toEqual({
      ...box,
      bottomRight: { x: 400, y: 300 },
    });
  });

  test("gives the same quad when the corner goes across the opposite side", () => {
    expect(moveCorner(box, 0, { x: 350, y: 250 }, photo, minSide)).toBe(box);
    expect(moveCorner(box, 1, { x: 50, y: 150 }, photo, minSide)).toBe(box);
  });

  test("gives the same quad when a side becomes too short", () => {
    expect(moveCorner(box, 1, { x: 104, y: 100 }, photo, minSide)).toBe(box);
  });
});

describe("moveEdge", () => {
  test("moves the edge out of the quad for a positive distance and into it for a negative one", () => {
    expect(moveEdge(box, 0, 20, photo, minSide)).toEqual({
      ...box,
      topLeft: { x: 100, y: 80 },
      topRight: { x: 300, y: 80 },
    });
    expect(moveEdge(box, 1, -50, photo, minSide)).toEqual({
      ...box,
      topRight: { x: 250, y: 100 },
      bottomRight: { x: 250, y: 200 },
    });
    expect(moveEdge(box, 3, 30, photo, minSide)).toEqual({
      ...box,
      bottomLeft: { x: 70, y: 200 },
      topLeft: { x: 70, y: 100 },
    });
  });

  test("moves the corners along the two adjacent sides", () => {
    const trapezoid: Quad = {
      topLeft: { x: 150, y: 100 },
      topRight: { x: 250, y: 100 },
      bottomRight: { x: 300, y: 200 },
      bottomLeft: { x: 100, y: 200 },
    };
    const moved = moveEdge(trapezoid, 0, -50, photo, minSide);
    expect(moved.topLeft.x).toBeCloseTo(125);
    expect(moved.topLeft.y).toBeCloseTo(150);
    expect(moved.topRight.x).toBeCloseTo(275);
    expect(moved.topRight.y).toBeCloseTo(150);
    expect(moved.bottomRight).toEqual(trapezoid.bottomRight);
    expect(moved.bottomLeft).toEqual(trapezoid.bottomLeft);
  });

  test("moves a corner along the normal when its other side is almost parallel to the edge", () => {
    // The left side goes from (0, 101) to (100, 100): 0.6 degrees from the top edge. Its crossing
    // with the moved top edge is far out of the photo.
    const quad: Quad = { ...box, bottomLeft: { x: 0, y: 101 } };
    expect(isValidQuad(quad, photo, minSide)).toBe(true);
    const moved = moveEdge(quad, 0, 10, photo, minSide);
    expect(moved.topLeft.x).toBeCloseTo(100);
    expect(moved.topLeft.y).toBeCloseTo(90);
    expect(moved.topRight.x).toBeCloseTo(300);
    expect(moved.topRight.y).toBeCloseTo(90);
  });

  test("moves a corner along its other side when that side is more than 10 degrees from the edge", () => {
    // The left side is 12 degrees from the top edge: the corner moves along it, not along the normal.
    const angle = (12 * Math.PI) / 180;
    const quad: Quad = {
      ...box,
      bottomLeft: { x: 100 - 100 * Math.cos(angle), y: 100 + 100 * Math.sin(angle) },
    };
    expect(isValidQuad(quad, photo, minSide)).toBe(true);
    const moved = moveEdge(quad, 0, 10, photo, minSide);
    expect(moved.topLeft.x).toBeCloseTo(100 + 10 / Math.tan(angle));
    expect(moved.topLeft.y).toBeCloseTo(90);
  });

  test("keeps the moved corners in the photo", () => {
    expect(moveEdge(box, 0, 150, photo, minSide)).toEqual({
      ...box,
      topLeft: { x: 100, y: 0 },
      topRight: { x: 300, y: 0 },
    });
  });

  test("gives the same quad when the edge goes across the opposite side", () => {
    expect(moveEdge(box, 0, -150, photo, minSide)).toBe(box);
    expect(moveEdge(box, 0, -97, photo, minSide)).toBe(box);
  });
});
