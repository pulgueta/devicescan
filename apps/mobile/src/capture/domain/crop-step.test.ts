import { describe, expect, test } from "bun:test";

import { dragHandle } from "./crop-handles";
import { fullQuad, isValidQuad, minimumSide } from "./crop-quad";
import type { Quad } from "./crop-quad";
import { handleValueText } from "./crop-speech";
import { STEP_FRACTION, stepHandle } from "./crop-step";
import { quadToSource, quadToView } from "./crop-view";

// The shown photo: 1 % is 4 points across and 2 points down.
const size = { width: 400, height: 200 };
const square: Quad = {
  topLeft: { x: 100, y: 40 },
  topRight: { x: 300, y: 40 },
  bottomRight: { x: 300, y: 160 },
  bottomLeft: { x: 100, y: 160 },
};

function withTopEdgeAt(y: number): Quad {
  return { ...square, topLeft: { x: 100, y }, topRight: { x: 300, y } };
}

describe("stepHandle for a corner", () => {
  test("an increment moves each corner out by 1 % of the width and 1 % of the height", () => {
    expect(STEP_FRACTION).toBe(0.01);
    expect(stepHandle(square, 0, "increment", size)).toEqual({
      quad: { ...square, topLeft: { x: 96, y: 38 } },
      moved: true,
    });
    expect(stepHandle(square, 1, "increment", size).quad.topRight).toEqual({ x: 304, y: 38 });
    expect(stepHandle(square, 2, "increment", size).quad.bottomRight).toEqual({ x: 304, y: 162 });
    expect(stepHandle(square, 3, "increment", size).quad.bottomLeft).toEqual({ x: 96, y: 162 });
  });

  test("a decrement moves each corner in", () => {
    expect(stepHandle(square, 0, "decrement", size)).toEqual({
      quad: { ...square, topLeft: { x: 104, y: 42 } },
      moved: true,
    });
    expect(stepHandle(square, 1, "decrement", size).quad.topRight).toEqual({ x: 296, y: 42 });
    expect(stepHandle(square, 2, "decrement", size).quad.bottomRight).toEqual({ x: 296, y: 158 });
    expect(stepHandle(square, 3, "decrement", size).quad.bottomLeft).toEqual({ x: 104, y: 158 });
  });

  test("the four directions move the corner by 1 % of the width or the height", () => {
    expect(stepHandle(square, 2, "moveLeft", size).quad.bottomRight).toEqual({ x: 296, y: 160 });
    expect(stepHandle(square, 2, "moveRight", size).quad.bottomRight).toEqual({ x: 304, y: 160 });
    expect(stepHandle(square, 2, "moveUp", size).quad.bottomRight).toEqual({ x: 300, y: 158 });
    expect(stepHandle(square, 2, "moveDown", size).quad.bottomRight).toEqual({ x: 300, y: 162 });
  });

  test("keeps the corner in the photo: a step near the border moves it to the border", () => {
    const near = { ...square, topLeft: { x: 2, y: 40 } };
    expect(stepHandle(near, 0, "increment", size)).toEqual({
      quad: { ...square, topLeft: { x: 0, y: 38 } },
      moved: true,
    });
  });
});

describe("stepHandle for an edge", () => {
  test("an increment moves each edge out by 1 % of the dimension that it faces", () => {
    expect(stepHandle(square, 4, "increment", size)).toEqual({
      quad: { ...square, topLeft: { x: 100, y: 38 }, topRight: { x: 300, y: 38 } },
      moved: true,
    });
    const right = stepHandle(square, 5, "increment", size).quad;
    expect([right.topRight, right.bottomRight]).toEqual([
      { x: 304, y: 40 },
      { x: 304, y: 160 },
    ]);
    const bottom = stepHandle(square, 6, "increment", size).quad;
    expect([bottom.bottomRight, bottom.bottomLeft]).toEqual([
      { x: 300, y: 162 },
      { x: 100, y: 162 },
    ]);
    const left = stepHandle(square, 7, "increment", size).quad;
    expect([left.bottomLeft, left.topLeft]).toEqual([
      { x: 96, y: 160 },
      { x: 96, y: 40 },
    ]);
  });

  test("a decrement moves each edge in", () => {
    const top = stepHandle(square, 4, "decrement", size).quad;
    expect([top.topLeft, top.topRight]).toEqual([
      { x: 100, y: 42 },
      { x: 300, y: 42 },
    ]);
    expect(stepHandle(square, 5, "decrement", size).quad.topRight).toEqual({ x: 296, y: 40 });
    expect(stepHandle(square, 6, "decrement", size).quad.bottomLeft).toEqual({ x: 100, y: 158 });
    expect(stepHandle(square, 7, "decrement", size).quad.topLeft).toEqual({ x: 104, y: 40 });
  });

  test("an edge must move at least half a step along its normal", () => {
    // A step is 2 points. The top edge can move only as far as the photo border.
    const near = withTopEdgeAt(0.5);
    expect(stepHandle(near, 4, "increment", size)).toEqual({ quad: near, moved: false });
    expect(stepHandle(withTopEdgeAt(1), 4, "increment", size)).toEqual({
      quad: withTopEdgeAt(0),
      moved: true,
    });
  });

  test("a direction step changes nothing: an edge has only the swipe up and down", () => {
    expect(stepHandle(square, 4, "moveLeft", size)).toEqual({ quad: square, moved: false });
  });
});

describe("stepHandle refuses a step that breaks a crop rule", () => {
  test("at the border of the photo", () => {
    const full = fullQuad(size);
    expect(stepHandle(full, 0, "increment", size)).toEqual({ quad: full, moved: false });
    expect(stepHandle(full, 2, "moveRight", size)).toEqual({ quad: full, moved: false });
    expect(stepHandle(full, 4, "increment", size)).toEqual({ quad: full, moved: false });
    expect(stepHandle(full, 7, "increment", size)).toEqual({ quad: full, moved: false });
  });

  test("an increment at the top of the photo does not make a trapezoid narrower", () => {
    // The photo is 400 by 200 points. The top edge is at the top of the photo.
    const trapezoid: Quad = {
      topLeft: { x: 50, y: 0 },
      topRight: { x: 350, y: 0 },
      bottomRight: { x: 390, y: 200 },
      bottomLeft: { x: 10, y: 200 },
    };
    expect(stepHandle(trapezoid, 4, "increment", size)).toEqual({ quad: trapezoid, moved: false });
  });

  test("at the minimum side", () => {
    // The minimum side is 4 points (2 % of the short edge). The crop is 6 points wide.
    expect(minimumSide(size)).toBe(4);
    const narrow: Quad = {
      topLeft: { x: 100, y: 40 },
      topRight: { x: 106, y: 40 },
      bottomRight: { x: 106, y: 160 },
      bottomLeft: { x: 100, y: 160 },
    };
    expect(stepHandle(narrow, 7, "decrement", size)).toEqual({ quad: narrow, moved: false });
    expect(stepHandle(narrow, 0, "decrement", size)).toEqual({ quad: narrow, moved: false });
  });

  test("when the shape stops being convex", () => {
    // The top-left corner is just above the line from the bottom-left to the top-right corner.
    const thin: Quad = {
      topLeft: { x: 198, y: 99 },
      topRight: { x: 300, y: 40 },
      bottomRight: { x: 300, y: 160 },
      bottomLeft: { x: 100, y: 160 },
    };
    expect(isValidQuad(thin, size, minimumSide(size))).toBe(true);
    expect(stepHandle(thin, 0, "decrement", size)).toEqual({ quad: thin, moved: false });
  });
});

describe("stepHandle does not snap", () => {
  test("a step that ends near a line goes to its exact position, but a drag snaps", () => {
    // A vertical line 1 point to the left of the corner after the step.
    const segments = [{ start: { x: 95, y: 0 }, end: { x: 95, y: 200 } }];
    expect(stepHandle(square, 0, "increment", size).quad.topLeft).toEqual({ x: 96, y: 38 });
    const drag = dragHandle(square, square, 0, { x: -4, y: -2 }, { size, segments });
    expect(drag).toEqual({ quad: { ...square, topLeft: { x: 95, y: 38 } }, snapped: true });
  });
});

describe("stepHandle on a turned page", () => {
  // The upright source photo is 400 x 300. Turned by 90 or 270 degrees it shows as 300 x 400 at a
  // scale of 1, thus 1 % is 3 points across and 4 points down.
  const source = { width: 400, height: 300 };
  const rect = { x: 0, y: 0, width: 300, height: 400 };
  const shown = { width: 300, height: 400 };
  const stored: Quad = {
    topLeft: { x: 50, y: 30 },
    topRight: { x: 350, y: 30 },
    bottomRight: { x: 350, y: 270 },
    bottomLeft: { x: 50, y: 270 },
  };

  test("90 degrees: the top-left handle on the screen moves the stored bottom-left corner", () => {
    const view = quadToView(stored, source, 90, rect);
    expect(view.topLeft).toEqual({ x: 30, y: 50 });
    expect(handleValueText(view, 0, shown, [])).toBe("10 % from the left, 13 % from the top.");
    const next = stepHandle(view, 0, "increment", shown);
    expect(next.quad.topLeft).toEqual({ x: 27, y: 46 });
    expect(handleValueText(next.quad, 0, shown, [])).toBe("9 % from the left, 12 % from the top.");
    expect(quadToSource(next.quad, source, 90, rect)).toEqual({
      ...stored,
      bottomLeft: { x: 46, y: 273 },
    });
  });

  test("270 degrees: the right edge on the screen moves the stored bottom edge", () => {
    const view = quadToView(stored, source, 270, rect);
    expect(handleValueText(view, 5, shown, [])).toBe("90 % from the left.");
    const next = stepHandle(view, 5, "increment", shown);
    expect(handleValueText(next.quad, 5, shown, [])).toBe("91 % from the left.");
    expect(quadToSource(next.quad, source, 270, rect)).toEqual({
      ...stored,
      bottomRight: { x: 350, y: 273 },
      bottomLeft: { x: 50, y: 273 },
    });
  });
});
