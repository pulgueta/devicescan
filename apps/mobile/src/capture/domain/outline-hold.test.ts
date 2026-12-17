import { describe, expect, test } from "bun:test";

import type { FrameOutline, FrameQuad } from "./frame-outline";
import {
  NO_SHOWN_OUTLINE,
  OUTLINE_HOLD_MS,
  nextShownOutline,
  shownAfterResult,
} from "./outline-hold";
import type { ShownOutline } from "./outline-hold";

const square = (left: number, top: number, size: number): FrameQuad => ({
  topLeft: { x: left, y: top },
  topRight: { x: left + size, y: top },
  bottomRight: { x: left + size, y: top + size },
  bottomLeft: { x: left, y: top + size },
});

const result = (corners: FrameQuad | null, timeMs: number): FrameOutline => ({
  corners,
  confidence: corners ? 0.9 : 0,
  frameWidth: 480,
  frameHeight: 640,
  sharpness: corners ? 0.6 : 0,
  timeMs,
  lightLevel: 0.5,
  detectMs: 4,
});

const run = (results: FrameOutline[]) =>
  results.reduce<ShownOutline>((shown, next) => nextShownOutline(shown, next), NO_SHOWN_OUTLINE);

describe("nextShownOutline", () => {
  test("shows nothing before the first outline", () => {
    expect(nextShownOutline(NO_SHOWN_OUTLINE, result(null, 100)).corners).toBeNull();
  });

  test("shows the first outline as it is, with the size of its frame", () => {
    const shown = run([result(square(0.2, 0.2, 0.5), 100)]);
    expect(shown.corners).toEqual(square(0.2, 0.2, 0.5));
    expect(shown.frameWidth).toBe(480);
    expect(shown.frameHeight).toBe(640);
  });

  test("keeps the last outline when one frame has none", () => {
    const shown = run([result(square(0.2, 0.2, 0.5), 100), result(null, 133)]);
    expect(shown.corners).toEqual(square(0.2, 0.2, 0.5));
  });

  test("keeps the last outline for the hold time, then removes it", () => {
    const first = result(square(0.2, 0.2, 0.5), 100);
    expect(run([first, result(null, 100 + OUTLINE_HOLD_MS)]).corners).not.toBeNull();
    expect(run([first, result(null, 100 + OUTLINE_HOLD_MS + 1)]).corners).toBeNull();
  });

  test("keeps the outline for 300 ms after the last frame with an outline, not longer", () => {
    // Literal values: a change of OUTLINE_HOLD_MS makes this test fail.
    const first = result(square(0.2, 0.2, 0.5), 1000);
    expect(run([first, result(null, 1300)]).corners).toEqual(square(0.2, 0.2, 0.5));
    expect(run([first, result(null, 1301)]).corners).toBeNull();
  });

  test("measures the hold time from the last frame with an outline", () => {
    const shown = run([
      result(square(0.2, 0.2, 0.5), 100),
      result(null, 200),
      result(null, 300),
      result(null, 100 + OUTLINE_HOLD_MS + 1),
    ]);
    expect(shown.corners).toBeNull();
  });

  test("moves only half of the way on a small change, so the outline does not shake", () => {
    const shown = run([result(square(0.2, 0.2, 0.5), 100), result(square(0.22, 0.2, 0.5), 133)]);
    expect(shown.corners?.topLeft.x).toBeCloseTo(0.21, 9);
    expect(shown.corners?.topLeft.y).toBeCloseTo(0.2, 9);
  });

  test("goes to a new outline at once when the page moved", () => {
    const shown = run([result(square(0.2, 0.2, 0.5), 100), result(square(0.3, 0.2, 0.5), 133)]);
    expect(shown.corners).toEqual(square(0.3, 0.2, 0.5));
  });

  test("does not keep an outline when the time goes back (the camera started again)", () => {
    const shown = run([result(square(0.2, 0.2, 0.5), 5_000), result(null, 40)]);
    expect(shown.corners).toBeNull();
  });

  test("does not blend an outline of a frame with a different size", () => {
    const first = result(square(0.2, 0.2, 0.5), 100);
    const turned = { ...result(square(0.21, 0.2, 0.5), 133), frameWidth: 640, frameHeight: 480 };
    const shown = run([first, turned]);
    expect(shown.corners).toEqual(square(0.21, 0.2, 0.5));
    expect(shown.frameWidth).toBe(640);
  });
});

describe("shownAfterResult", () => {
  const shownPage = run([result(square(0.2, 0.2, 0.5), 100)]);

  test("follows the hold rule while the detection is on", () => {
    const next = shownAfterResult(shownPage, result(square(0.21, 0.2, 0.5), 133), true);
    expect(next).toEqual(nextShownOutline(shownPage, result(square(0.21, 0.2, 0.5), 133)));
  });

  test("removes the outline when the detection gives no result (null)", () => {
    expect(shownAfterResult(shownPage, null, true)).toEqual(NO_SHOWN_OUTLINE);
  });

  test("does not show a result that arrives after the detection stopped", () => {
    // The frame thread can complete a detection after the stop: its result must not stay.
    const late = result(square(0.3, 0.3, 0.4), 166);
    expect(shownAfterResult(NO_SHOWN_OUTLINE, late, false)).toEqual(NO_SHOWN_OUTLINE);
    expect(shownAfterResult(shownPage, late, false)).toEqual(NO_SHOWN_OUTLINE);
  });
});
