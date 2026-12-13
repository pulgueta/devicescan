import { describe, expect, test } from "bun:test";

import { fullQuad, isValidQuad, minimumSide, type Point, type Quad, type Size } from "./crop-quad";
import { quadToSource, quadToView, segmentsToView, shownRect, toSource, toView } from "./crop-view";
import type { Rotation } from "./page-rotation";

/** A photo that is wider than high, as from a phone in landscape. */
const source = { width: 4000, height: 3000 };
const box = { width: 400, height: 400 };
const rotations: Rotation[] = [0, 90, 180, 270];

function expectNear(actual: Point, expected: Point) {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
}

/** A page that is not a rectangle, so that each corner is different. */
const page: Quad = {
  topLeft: { x: 600, y: 400 },
  topRight: { x: 3300, y: 500 },
  bottomRight: { x: 3500, y: 2700 },
  bottomLeft: { x: 400, y: 2500 },
};

describe("shownRect", () => {
  test("fits the photo in the box and puts it in the middle", () => {
    expect(shownRect(source, 0, box)).toEqual({ x: 0, y: 50, width: 400, height: 300 });
    expect(shownRect(source, 180, box)).toEqual({ x: 0, y: 50, width: 400, height: 300 });
  });

  test("uses the turned size for a quarter turn", () => {
    expect(shownRect(source, 90, box)).toEqual({ x: 50, y: 0, width: 300, height: 400 });
    expect(shownRect(source, 270, { width: 600, height: 400 })).toEqual({
      x: 150,
      y: 0,
      width: 300,
      height: 400,
    });
  });
});

describe("toView and toSource", () => {
  test("give back the same point for the four turns", () => {
    for (const rotation of rotations) {
      const rect = shownRect(source, rotation, box);
      for (const point of [
        { x: 0, y: 0 },
        { x: 4000, y: 3000 },
        { x: 1234, y: 567 },
        { x: 4000, y: 0 },
      ]) {
        expectNear(toSource(toView(point, source, rotation, rect), source, rotation, rect), point);
      }
    }
  });

  test("turn the photo clockwise", () => {
    // The top-left corner of the photo goes to the top right after a quarter turn clockwise.
    const turned = shownRect(source, 90, box);
    expectNear(toView({ x: 0, y: 0 }, source, 90, turned), { x: 350, y: 0 });
    expectNear(toView({ x: 0, y: 3000 }, source, 90, turned), { x: 50, y: 0 });
    expectNear(toView({ x: 4000, y: 0 }, source, 180, shownRect(source, 180, box)), {
      x: 0,
      y: 350,
    });
    expectNear(toView({ x: 0, y: 0 }, source, 270, shownRect(source, 270, box)), {
      x: 50,
      y: 400,
    });
    expectNear(toView({ x: 2000, y: 1500 }, source, 0, shownRect(source, 0, box)), {
      x: 200,
      y: 200,
    });
  });
});

describe("toSource for a point outside the shown photo", () => {
  test("gives the nearest point of the photo", () => {
    const rect = shownRect(source, 0, box);
    expect(toSource({ x: -10, y: 20 }, source, 0, rect)).toEqual({ x: 0, y: 0 });
    expect(toSource({ x: 420, y: 380 }, source, 0, rect)).toEqual({ x: 4000, y: 3000 });
    expect(toSource({ x: 200, y: 10 }, source, 0, rect)).toEqual({ x: 2000, y: 0 });
    // A quarter turn: a point on the left of the shown photo is below the source photo.
    const turned = shownRect(source, 90, box);
    expect(toSource({ x: 20, y: 200 }, source, 90, turned)).toEqual({ x: 2000, y: 3000 });
  });
});

describe("quadToView and quadToSource", () => {
  test("give back the full photo in the photo for each turn, also with a box that gives fractions", () => {
    const sizes: Size[] = [source, { width: 1000, height: 4683 }, { width: 4020, height: 3171 }];
    const boxes: Size[] = [box, { width: 333.3, height: 517.7 }, { width: 390, height: 844 }];
    for (const size of sizes) {
      for (const shownIn of boxes) {
        for (const rotation of rotations) {
          const rect = shownRect(size, rotation, shownIn);
          const full = fullQuad(size);
          const back = quadToSource(quadToView(full, size, rotation, rect), size, rotation, rect);
          expect(isValidQuad(back, size, minimumSide(size))).toBe(true);
          for (const corner of [back.topLeft, back.topRight, back.bottomRight, back.bottomLeft]) {
            expect(corner.x >= 0 && corner.x <= size.width).toBe(true);
            expect(corner.y >= 0 && corner.y <= size.height).toBe(true);
          }
          expectNear(back.topLeft, full.topLeft);
          expectNear(back.bottomRight, full.bottomRight);
        }
      }
    }
  });

  test("give back the same corners for the four turns", () => {
    for (const rotation of rotations) {
      const rect = shownRect(source, rotation, box);
      const back = quadToSource(quadToView(page, source, rotation, rect), source, rotation, rect);
      expectNear(back.topLeft, page.topLeft);
      expectNear(back.topRight, page.topRight);
      expectNear(back.bottomRight, page.bottomRight);
      expectNear(back.bottomLeft, page.bottomLeft);
    }
  });

  test("put the stored bottom-left corner at the top-left handle of a page turned by 90 degrees", () => {
    // The rule of `rotatedQuad`: after a quarter turn clockwise, the stored bottom-left corner of the
    // page is at the top left on the screen.
    const rect = shownRect(source, 90, box);
    const view = quadToView(page, source, 90, rect);
    expectNear(view.topLeft, toView(page.bottomLeft, source, 90, rect));
    const corners = [view.topLeft, view.topRight, view.bottomRight, view.bottomLeft];
    const first = view.topLeft.x + view.topLeft.y;
    expect(corners.every((corner) => corner.x + corner.y >= first)).toBe(true);
  });

  test("put each handle at its place on the screen for each turn", () => {
    for (const rotation of rotations) {
      const view = quadToView(page, source, rotation, shownRect(source, rotation, box));
      // Clockwise on the screen from the top left: the order that the perspective step needs.
      expect(view.topLeft.x + view.topLeft.y).toBeLessThan(view.bottomRight.x + view.bottomRight.y);
      expect(view.topRight.x - view.topRight.y).toBeGreaterThan(
        view.bottomLeft.x - view.bottomLeft.y,
      );
    }
  });
});

describe("segmentsToView", () => {
  test("maps the two ends of each segment", () => {
    const rect = shownRect(source, 90, box);
    const segment = { start: { x: 0, y: 0 }, end: { x: 4000, y: 3000 } };
    expect(segmentsToView([segment], source, 90, rect)).toEqual([
      {
        start: toView(segment.start, source, 90, rect),
        end: toView(segment.end, source, 90, rect),
      },
    ]);
  });
});
