import { describe, expect, test } from "bun:test";

import {
  frameTimeMs,
  orderCorners,
  outlineInView,
  polygonPoints,
  rotationOf,
  visibleArea,
} from "./frame-outline";
import type { FrameQuad } from "./frame-outline";

const quad = (...p: [number, number][]): FrameQuad => {
  const [a, b, c, d] = p.map(([x, y]) => ({ x, y }));
  if (!a || !b || !c || !d) throw new Error("A quad has four points.");
  return { topLeft: a, topRight: b, bottomRight: c, bottomLeft: d };
};

const rounded = (q: FrameQuad) =>
  [q.topLeft, q.topRight, q.bottomRight, q.bottomLeft].map((p) => [
    Math.round(p.x * 1000) / 1000,
    Math.round(p.y * 1000) / 1000,
  ]);

describe("rotationOf", () => {
  test("gives the clockwise turn that makes the frame upright", () => {
    // VisionCamera 5.2.5: "left" means that the top of the image is at the left edge of the buffer.
    // Turn the pixels 90 degrees clockwise to make them upright. Android: the CameraX
    // `rotationDegrees` 90 gives "left". An upright phone with the back camera gives "left".
    expect(rotationOf("up")).toBe(0);
    expect(rotationOf("left")).toBe(90);
    expect(rotationOf("down")).toBe(180);
    expect(rotationOf("right")).toBe(270);
  });
});

describe("frameTimeMs", () => {
  test("reads the frame time of iOS in seconds", () => {
    expect(frameTimeMs(12.5, "ios")).toBe(12_500);
  });

  test("reads the frame time of Android in nanoseconds", () => {
    expect(frameTimeMs(12_500_000_000, "android")).toBe(12_500);
  });
});

describe("orderCorners", () => {
  const expected = [
    [0.1, 0.1],
    [0.9, 0.15],
    [0.85, 0.9],
    [0.15, 0.85],
  ];

  test("keeps corners that are already in order", () => {
    const q = quad([0.1, 0.1], [0.9, 0.15], [0.85, 0.9], [0.15, 0.85]);
    expect(rounded(orderCorners(q))).toEqual(expected);
  });

  test("puts the corners clockwise on the screen from the corner nearest to the top left", () => {
    // Counter-clockwise, starting at the bottom right.
    const q = quad([0.85, 0.9], [0.9, 0.15], [0.1, 0.1], [0.15, 0.85]);
    expect(rounded(orderCorners(q))).toEqual(expected);
  });

  test("orders a page that is turned almost 45 degrees", () => {
    const q = quad([0.5, 0.9], [0.1, 0.52], [0.5, 0.1], [0.9, 0.5]);
    // The first corner has the smallest x + y; the order goes clockwise on the screen.
    expect(rounded(orderCorners(q))).toEqual([
      [0.5, 0.1],
      [0.9, 0.5],
      [0.5, 0.9],
      [0.1, 0.52],
    ]);
  });
});

describe("outlineInView", () => {
  const full = quad([0, 0], [1, 0], [1, 1], [0, 1]);

  test("fills a view with the same aspect as the frame", () => {
    const q = outlineInView(full, { width: 480, height: 640 }, { width: 300, height: 400 });
    expect(rounded(q)).toEqual([
      [0, 0],
      [300, 0],
      [300, 400],
      [0, 400],
    ]);
  });

  test("crops the sides of a portrait frame in a narrow view (cover)", () => {
    // Frame 3:4 in a 9:19.5 view: the height fills the view (780), the width is 585 and 105 is out of
    // the view on each side.
    const q = outlineInView(full, { width: 480, height: 640 }, { width: 360, height: 780 });
    expect(rounded(q)).toEqual([
      [-112.5, 0],
      [472.5, 0],
      [472.5, 780],
      [-112.5, 780],
    ]);
  });

  test("crops the top and the bottom of a portrait frame in a wide view (cover)", () => {
    const q = outlineInView(full, { width: 480, height: 640 }, { width: 600, height: 400 });
    expect(rounded(q)).toEqual([
      [0, -200],
      [600, -200],
      [600, 600],
      [0, 600],
    ]);
  });

  test("maps a landscape frame into a portrait view", () => {
    // Frame 4:3 in a 3:4 view: the height fills the view, the width is 533.333.
    const q = outlineInView(
      quad([0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]),
      { width: 640, height: 480 },
      { width: 300, height: 400 },
    );
    expect(rounded(q)).toEqual([
      [16.667, 100],
      [283.333, 100],
      [283.333, 300],
      [16.667, 300],
    ]);
  });

  test("keeps the centre of the frame at the centre of the view", () => {
    const centre = quad([0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]);
    for (const frame of [
      { width: 480, height: 640 },
      { width: 640, height: 480 },
    ]) {
      for (const view of [
        { width: 360, height: 780 },
        { width: 800, height: 300 },
      ]) {
        const q = outlineInView(centre, frame, view);
        expect(q.topLeft.x).toBeCloseTo(view.width / 2, 6);
        expect(q.topLeft.y).toBeCloseTo(view.height / 2, 6);
      }
    }
  });
});

describe("polygonPoints", () => {
  test("gives the SVG points of the four corners", () => {
    expect(polygonPoints(quad([1, 2], [3.25, 4], [5, 6], [7, 8.5]))).toBe("1,2 3.25,4 5,6 7,8.5");
  });
});

describe("visibleArea", () => {
  test("gives the part of the frame that the view shows with the resize mode cover", () => {
    // A 480 x 640 frame on a phone view of 390 x 844 points: the preview fills the height, and the
    // two sides of the frame are cut equally.
    const area = visibleArea({ width: 480, height: 640 }, { width: 390, height: 844 });
    const shownWidth = 390 / (844 / 640) / 480;
    expect(area.top).toBe(0);
    expect(area.bottom).toBe(1);
    expect(area.left).toBeCloseTo((1 - shownWidth) / 2, 6);
    expect(area.right).toBeCloseTo(1 - (1 - shownWidth) / 2, 6);
    // It is the inverse of `outlineInView`: the visible area fills the view.
    const corners = quad(
      [area.left, area.top],
      [area.right, area.top],
      [area.right, area.bottom],
      [area.left, area.bottom],
    );
    expect(
      rounded(outlineInView(corners, { width: 480, height: 640 }, { width: 390, height: 844 })),
    ).toEqual([
      [0, 0],
      [390, 0],
      [390, 844],
      [0, 844],
    ]);
  });

  test("gives the full frame for a view of the same aspect and for a view with no size", () => {
    const full = { left: 0, top: 0, right: 1, bottom: 1 };
    expect(visibleArea({ width: 480, height: 640 }, { width: 300, height: 400 })).toEqual(full);
    expect(visibleArea({ width: 480, height: 640 }, { width: 0, height: 0 })).toEqual(full);
    expect(visibleArea({ width: 0, height: 0 }, { width: 390, height: 844 })).toEqual(full);
  });
});
