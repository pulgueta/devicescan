import { describe, expect, test } from "bun:test";

import { fullQuad } from "./crop-quad";
import type { Quad } from "./crop-quad";
import type { Segment } from "./crop-snap";
import {
  CORNER_MOVES,
  HANDLE_ORDER,
  ON_EDGE_TOLERANCE,
  STEP_REFUSED,
  handleHint,
  handleLabel,
  handleValueText,
  isOnPageEdge,
} from "./crop-speech";

const size = { width: 400, height: 200 };
const square: Quad = {
  topLeft: { x: 100, y: 40 },
  topRight: { x: 300, y: 40 },
  bottomRight: { x: 300, y: 160 },
  bottomLeft: { x: 100, y: 160 },
};

describe("the handle texts", () => {
  test("labels the 8 handles in the shown orientation, read clockwise from the top left", () => {
    expect(HANDLE_ORDER.map(handleLabel)).toEqual([
      "Top-left corner",
      "Top edge",
      "Top-right corner",
      "Right edge",
      "Bottom-right corner",
      "Bottom edge",
      "Bottom-left corner",
      "Left edge",
    ]);
  });

  test("gives a hint about the actions for each corner", () => {
    for (const corner of [0, 1, 2, 3]) {
      expect(handleHint(corner)).toBe("More directions are in the actions.");
    }
  });

  test("gives no hint for an edge", () => {
    for (const edge of [4, 5, 6, 7]) {
      expect(handleHint(edge)).toBeUndefined();
    }
  });

  test("gives the corner actions and the text for a refused step", () => {
    expect(CORNER_MOVES).toEqual([
      { name: "moveLeft", label: "Move left" },
      { name: "moveRight", label: "Move right" },
      { name: "moveUp", label: "Move up" },
      { name: "moveDown", label: "Move down" },
    ]);
    expect(STEP_REFUSED).toBe("The handle cannot move more in this direction.");
  });
});

describe("handleValueText", () => {
  test("gives a corner from the left and from the top, in percent of the shown photo", () => {
    expect(handleValueText(square, 0, size, [])).toBe("25 % from the left, 20 % from the top.");
    expect(handleValueText(square, 2, size, [])).toBe("75 % from the left, 80 % from the top.");
  });

  test("gives both distances for the top-right and bottom-left corners", () => {
    expect(handleValueText(square, 1, size, [])).toBe("75 % from the left, 20 % from the top.");
    expect(handleValueText(square, 3, size, [])).toBe("25 % from the left, 80 % from the top.");
  });

  test("gives the middle of an edge: top and bottom from the top, left and right from the left", () => {
    expect([4, 5, 6, 7].map((handle) => handleValueText(square, handle, size, []))).toEqual([
      "20 % from the top.",
      "75 % from the left.",
      "80 % from the top.",
      "25 % from the left.",
    ]);
  });

  test("rounds to whole numbers", () => {
    const quad = { ...square, topLeft: { x: 49.6, y: 25 } };
    // 12.4 % and 12.5 %.
    expect(handleValueText(quad, 0, size, [])).toBe("12 % from the left, 13 % from the top.");
  });

  test("rounds 12.5 % from the left up to 13 %", () => {
    const quad = { ...square, topLeft: { x: 50, y: 40 } };
    expect(handleValueText(quad, 0, size, [])).toBe("13 % from the left, 20 % from the top.");
  });

  test("gives 0 % and 100 % at the borders of the photo", () => {
    const full = fullQuad(size);
    expect(handleValueText(full, 0, size, [])).toBe("0 % from the left, 0 % from the top.");
    expect(handleValueText(full, 2, size, [])).toBe("100 % from the left, 100 % from the top.");
    expect(handleValueText(full, 6, size, [])).toBe("100 % from the top.");
  });

  test("adds the edge state when two lines cross at a corner", () => {
    const segments = [...at(40), { start: { x: 100, y: 0 }, end: { x: 100, y: 200 } }];
    expect(handleValueText(square, 0, size, segments)).toBe(
      "25 % from the left, 20 % from the top. On a page edge.",
    );
  });

  test("adds the edge state when the handle is on a line that the app found", () => {
    const segments: Segment[] = [{ start: { x: 0, y: 40 }, end: { x: 400, y: 40 } }];
    expect(handleValueText(square, 0, size, segments)).toBe(
      "25 % from the left, 20 % from the top. On a page edge.",
    );
    expect(handleValueText(square, 4, size, segments)).toBe("20 % from the top. On a page edge.");
    expect(handleValueText(square, 6, size, segments)).toBe("80 % from the top.");
  });
});

/** A horizontal line across the photo at `y`. */
function at(y: number): Segment[] {
  return [{ start: { x: 0, y }, end: { x: 400, y } }];
}

describe("isOnPageEdge", () => {
  test("uses a tolerance of 2 points, inclusive", () => {
    expect(ON_EDGE_TOLERANCE).toBe(2);
    expect(isOnPageEdge(square, 0, at(40))).toBe(true);
    expect(isOnPageEdge(square, 0, at(42))).toBe(true);
    expect(isOnPageEdge(square, 0, at(43))).toBe(false);
    expect(isOnPageEdge(square, 4, at(38))).toBe(true);
    expect(isOnPageEdge(square, 4, at(37))).toBe(false);
  });

  test("an edge needs a line in about the same direction", () => {
    // A vertical line through the middle of the top edge.
    const across: Segment[] = [{ start: { x: 200, y: 0 }, end: { x: 200, y: 200 } }];
    expect(isOnPageEdge(square, 4, across)).toBe(false);
  });

  test("is false with no segments", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].some((handle) => isOnPageEdge(square, handle, []))).toBe(false);
  });
});
