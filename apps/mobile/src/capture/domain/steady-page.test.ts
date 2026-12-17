import { describe, expect, test } from "bun:test";

import type { FrameOutline, FrameQuad } from "./frame-outline";
import {
  EDGE_MARGIN,
  FULL_FRAME,
  MIN_PAGE_AREA,
  MIN_SHARPNESS,
  NO_STEADY_PAGE,
  RELATIVE_SHARPNESS,
  STEADY_MOVE,
  STEADY_MS,
  isReadyToCapture,
  nextSteadyPage,
  pageFit,
} from "./steady-page";
import type { SteadyPage } from "./steady-page";

const FRAME = { width: 480, height: 640 };
// The movement limit in the parts (0 to 1) of the frame width: 2 % of the diagonal of 800 pixels is
// 16 pixels, which is 16 / 480 of the width.
const LIMIT_X = (STEADY_MOVE * Math.hypot(FRAME.width, FRAME.height)) / FRAME.width;

const square = (left: number, top: number, width: number, height = width): FrameQuad => ({
  topLeft: { x: left, y: top },
  topRight: { x: left + width, y: top },
  bottomRight: { x: left + width, y: top + height },
  bottomLeft: { x: left, y: top + height },
});

// A page in the middle of the frame, 60 % of its width and 50 % of its height.
const PAGE = square(0.2, 0.25, 0.6, 0.5);

const result = (corners: FrameQuad | null, timeMs: number, sharpness = 0.6): FrameOutline => ({
  corners,
  confidence: corners ? 0.9 : 0,
  frameWidth: FRAME.width,
  frameHeight: FRAME.height,
  sharpness: corners ? sharpness : 0,
  timeMs,
  lightLevel: 0.5,
  detectMs: 2,
});

const run = (results: FrameOutline[], start: SteadyPage = NO_STEADY_PAGE) =>
  results.reduce(nextSteadyPage, start);

/** One frame every 33 ms (30 frames per second) from `fromMs` to `toMs`. */
const frames = (corners: FrameQuad | null, fromMs: number, toMs: number, sharpness = 0.6) => {
  const list: FrameOutline[] = [];
  for (let t = fromMs; t <= toMs; t += 33) list.push(result(corners, t, sharpness));
  return list;
};

describe("the constants", () => {
  test("have the values of the specification and of the design note", () => {
    expect(STEADY_MS).toBe(800);
    expect(STEADY_MOVE).toBe(0.02);
    expect(MIN_PAGE_AREA).toBe(0.2);
    expect(EDGE_MARGIN).toBe(0.02);
    expect(MIN_SHARPNESS).toBe(0.25);
    expect(RELATIVE_SHARPNESS).toBe(0.8);
  });
});

describe("pageFit", () => {
  test("a large page in the view is good", () => {
    expect(pageFit(PAGE, FULL_FRAME)).toEqual({ kind: "good" });
  });

  test("a page that fills less than the minimum part of the view is small", () => {
    // 0.4 x 0.45 = 0.18 of the frame.
    expect(pageFit(square(0.3, 0.3, 0.4, 0.45), FULL_FRAME)).toEqual({ kind: "small" });
    // 0.4 x 0.55 = 0.22 of the frame.
    expect(pageFit(square(0.3, 0.2, 0.4, 0.55), FULL_FRAME)).toEqual({ kind: "good" });
  });

  test("the page area is compared with the visible area, not with the frame (real values)", () => {
    // A tall phone shows about 60 % of the frame width (resize mode "cover"). The page fills
    // 0.4 x 0.45 = 0.18 of the frame, which is 0.3 of the visible area: about a third of the screen.
    const visible = { left: 0.2, top: 0, right: 0.8, bottom: 1 };
    const page = square(0.3, 0.3, 0.4, 0.45);
    expect(pageFit(page, visible)).toEqual({ kind: "good" });
    // When the view shows the full frame, the same page fills only 0.18 of the view.
    expect(pageFit(page, FULL_FRAME)).toEqual({ kind: "small" });
  });

  test("a corner at the frame border is a cut page", () => {
    expect(pageFit(square(0.01, 0.2, 0.6, 0.5), FULL_FRAME)).toEqual({ kind: "cut", side: "left" });
    expect(pageFit(square(0.39, 0.2, 0.6, 0.5), FULL_FRAME)).toEqual({
      kind: "cut",
      side: "right",
    });
    expect(pageFit(square(0.2, 0.005, 0.6, 0.5), FULL_FRAME)).toEqual({ kind: "cut", side: "top" });
    expect(pageFit(square(0.2, 0.49, 0.6, 0.5), FULL_FRAME)).toEqual({
      kind: "cut",
      side: "bottom",
    });
    // Just in the margin.
    const margin = EDGE_MARGIN + 0.001;
    expect(pageFit(square(margin, 0.2, 0.6, 0.5), FULL_FRAME)).toEqual({ kind: "good" });
  });

  test("a page that goes out of the view at the left side is cut at the left side (real values)", () => {
    // A 480 x 640 frame on a view of 390 x 844 points shows the frame from x = 0.192 to x = 0.808.
    // The detector found the page from x = 0.12 to x = 0.62: its left part is in the frame but not
    // in the view.
    const visible = { left: 0.192, top: 0, right: 0.808, bottom: 1 };
    const page: FrameQuad = {
      topLeft: { x: 0.125, y: 0.22 },
      topRight: { x: 0.61, y: 0.2 },
      bottomRight: { x: 0.62, y: 0.71 },
      bottomLeft: { x: 0.12, y: 0.73 },
    };
    expect(pageFit(page, visible)).toEqual({ kind: "cut", side: "left" });
    // In the full frame it is good: the view decides, not the frame.
    expect(pageFit(page, FULL_FRAME)).toEqual({ kind: "good" });
  });

  test("the side where the page goes out most is the cut side", () => {
    // Out at the top by 0.03 and at the left by 0.1.
    expect(pageFit(square(-0.08, -0.01, 0.6, 0.5), FULL_FRAME)).toEqual({
      kind: "cut",
      side: "left",
    });
  });

  test("a page that is cut at two opposite sides is too large", () => {
    expect(pageFit(square(0.01, 0.2, 0.98, 0.5), FULL_FRAME)).toEqual({ kind: "too-large" });
    expect(pageFit(square(0.2, 0.01, 0.6, 0.98), FULL_FRAME)).toEqual({ kind: "too-large" });
  });
});

describe("nextSteadyPage", () => {
  test("starts the steady time at the first frame with an outline", () => {
    const state = run([result(PAGE, 1000)]);
    expect(state.reference).toEqual(PAGE);
    expect(state.sinceMs).toBe(1000);
    expect(state.bestSharpness).toBe(0.6);
  });

  test("keeps the start while each corner stays near the reference", () => {
    const moved = square(0.2 + LIMIT_X * 0.9, 0.25, 0.6, 0.5);
    const state = run([result(PAGE, 1000), result(moved, 1033), result(PAGE, 1066)]);
    expect(state.sinceMs).toBe(1000);
    expect(state.reference).toEqual(PAGE);
  });

  test("starts again when a corner moves more than the limit from the reference", () => {
    const moved = square(0.2 + LIMIT_X * 1.1, 0.25, 0.6, 0.5);
    const state = run([result(PAGE, 1000), result(moved, 1500)]);
    expect(state.sinceMs).toBe(1500);
    expect(state.reference).toEqual(moved);
  });

  test("a slow movement in small steps also starts again (the reference does not follow)", () => {
    const steps = [0, 1, 2, 3].map((i) =>
      result(square(0.2 + i * LIMIT_X * 0.5, 0.25, 0.6, 0.5), 1000 + i * 33),
    );
    expect(run(steps).sinceMs).toBe(1099);
  });

  test("a short gap with no outline does not start again, a long gap does", () => {
    const short = run([
      result(PAGE, 1000),
      result(null, 1100),
      result(null, 1300),
      result(PAGE, 1330),
    ]);
    expect(short.sinceMs).toBe(1000);
    const long = run([result(PAGE, 1000), result(null, 1100), result(null, 1301)]);
    expect(long).toEqual(NO_STEADY_PAGE);
  });

  test("starts again when the camera clock starts again or the frame size changes", () => {
    expect(run([result(PAGE, 5000), result(PAGE, 100)]).sinceMs).toBe(100);
    const other = { ...result(PAGE, 1100), frameWidth: 640, frameHeight: 480 };
    expect(run([result(PAGE, 1000), other]).sinceMs).toBe(1100);
  });

  test("keeps the best sharpness of the steady time", () => {
    const state = run([result(PAGE, 1000, 0.5), result(PAGE, 1033, 0.7), result(PAGE, 1066, 0.4)]);
    expect(state.bestSharpness).toBe(0.7);
    const again = nextSteadyPage(state, result(square(0.3, 0.25, 0.6, 0.5), 1100, 0.3));
    expect(again.bestSharpness).toBe(0.3);
  });
});

const steady = (sharpness = 0.6) => run(frames(PAGE, 1000, 1000 + STEADY_MS, sharpness));

describe("isReadyToCapture", () => {
  test("is true when the page is good, steady for the set time and sharp", () => {
    const last = result(PAGE, 1000 + STEADY_MS + 30);
    const state = nextSteadyPage(steady(), last);
    expect(isReadyToCapture(state, last, FULL_FRAME)).toBe(true);
  });

  test("is false before the set time", () => {
    const state = run(frames(PAGE, 1000, 1000 + STEADY_MS - 40));
    const last = result(PAGE, 1000 + STEADY_MS - 10);
    expect(isReadyToCapture(nextSteadyPage(state, last), last, FULL_FRAME)).toBe(false);
  });

  test("is false for a frame with no outline, a small page or a cut page", () => {
    const at = 1000 + STEADY_MS + 30;
    const none = result(null, at);
    expect(isReadyToCapture(nextSteadyPage(steady(), none), none, FULL_FRAME)).toBe(false);
    const small = square(0.35, 0.35, 0.3, 0.3);
    const smallState = run(frames(small, 1000, at));
    expect(isReadyToCapture(smallState, result(small, at), FULL_FRAME)).toBe(false);
    const cut = square(0.005, 0.25, 0.6, 0.5);
    const cutState = run(frames(cut, 1000, at));
    expect(isReadyToCapture(cutState, result(cut, at), FULL_FRAME)).toBe(false);
  });

  test("is false below the lowest sharpness", () => {
    const at = 1000 + STEADY_MS + 30;
    const blurred = result(PAGE, at, MIN_SHARPNESS - 0.01);
    const state = nextSteadyPage(steady(MIN_SHARPNESS - 0.01), blurred);
    expect(isReadyToCapture(state, blurred, FULL_FRAME)).toBe(false);
    const justSharp = result(PAGE, at, MIN_SHARPNESS);
    const justState = nextSteadyPage(steady(MIN_SHARPNESS), justSharp);
    expect(isReadyToCapture(justState, justSharp, FULL_FRAME)).toBe(true);
  });

  test("is false for a frame much less sharp than the best frame of the steady time", () => {
    const at = 1000 + STEADY_MS + 30;
    const shaken = result(PAGE, at, 0.8 * RELATIVE_SHARPNESS - 0.01);
    const state = nextSteadyPage(steady(0.8), shaken);
    expect(isReadyToCapture(state, shaken, FULL_FRAME)).toBe(false);
    const good = result(PAGE, at, 0.8 * RELATIVE_SHARPNESS);
    expect(isReadyToCapture(nextSteadyPage(steady(0.8), good), good, FULL_FRAME)).toBe(true);
  });

  test("is false when the state is for a different frame than the result", () => {
    const last = result(PAGE, 1000 + STEADY_MS + 30);
    expect(isReadyToCapture(steady(), last, FULL_FRAME)).toBe(false);
  });
});
