import { describe, expect, test } from "bun:test";

import { inverseRotation, nextRotation, rotatedQuad } from "./page-rotation";

/** The corners of a page in a photo, with a name for each corner. */
const quad = {
  topLeft: "A",
  topRight: "B",
  bottomRight: "C",
  bottomLeft: "D",
};

describe("nextRotation", () => {
  test("adds a quarter turn clockwise, and four turns give no turn", () => {
    expect(nextRotation(0)).toBe(90);
    expect(nextRotation(90)).toBe(180);
    expect(nextRotation(180)).toBe(270);
    expect(nextRotation(270)).toBe(0);
  });
});

describe("rotatedQuad", () => {
  test("keeps the corners with no turn", () => {
    expect(rotatedQuad(quad, 0)).toEqual(quad);
  });

  // The perspective step puts `topLeft` at the origin of the page (`perspective.cpp`). After a
  // quarter turn clockwise, the bottom-left corner of the page is at the top left.
  test("puts the bottom-left corner at the top left for a quarter turn clockwise", () => {
    expect(rotatedQuad(quad, 90)).toEqual({
      topLeft: "D",
      topRight: "A",
      bottomRight: "B",
      bottomLeft: "C",
    });
  });

  test("turns the page upside down for a half turn", () => {
    expect(rotatedQuad(quad, 180)).toEqual({
      topLeft: "C",
      topRight: "D",
      bottomRight: "A",
      bottomLeft: "B",
    });
  });

  test("puts the top-right corner at the top left for three quarter turns", () => {
    expect(rotatedQuad(quad, 270)).toEqual({
      topLeft: "B",
      topRight: "C",
      bottomRight: "D",
      bottomLeft: "A",
    });
  });

  test("gives the first corners after four quarter turns, one at a time", () => {
    let turned = quad;
    for (let step = 0; step < 4; step++) turned = rotatedQuad(turned, 90);
    expect(turned).toEqual(quad);
  });
});

describe("inverseRotation", () => {
  test("gives the turn that rotatedQuad undoes with", () => {
    expect(inverseRotation(0)).toBe(0);
    expect(inverseRotation(90)).toBe(270);
    expect(inverseRotation(180)).toBe(180);
    expect(inverseRotation(270)).toBe(90);
    for (const rotation of [0, 90, 180, 270] as const) {
      expect(rotatedQuad(rotatedQuad(quad, rotation), inverseRotation(rotation))).toEqual(quad);
    }
  });
});
