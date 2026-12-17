import { describe, expect, test } from "bun:test";

import type { FrameArea, FrameOutline, FrameQuad } from "../domain/frame-outline";
import { FULL_FRAME } from "../domain/frame-outline";
import { STEADY_MS } from "../domain/steady-page";
import {
  AUTO_CAPTURE_AFTER_RETURN,
  NO_AUTO_CAPTURE,
  REARM_ABSENT_MS,
  REARM_MOVE,
  autoCaptureStartsArmed,
  canTakeAutoPhoto,
  guidanceText,
  nextAutoCapture,
} from "./auto-capture";
import type { AutoCaptureInput, AutoCaptureState, Guidance } from "./auto-capture";

const square = (left: number, top: number, width: number, height = width): FrameQuad => ({
  topLeft: { x: left, y: top },
  topRight: { x: left + width, y: top },
  bottomRight: { x: left + width, y: top + height },
  bottomLeft: { x: left, y: top + height },
});

const PAGE = square(0.2, 0.25, 0.6, 0.5);

const result = (corners: FrameQuad | null, timeMs: number, sharpness = 0.6): FrameOutline => ({
  corners,
  confidence: corners ? 0.9 : 0,
  frameWidth: 480,
  frameHeight: 640,
  sharpness: corners ? sharpness : 0,
  timeMs,
  lightLevel: 0.5,
  detectMs: 2,
});

type Step = Partial<Omit<AutoCaptureInput, "result">> & { result: FrameOutline | null };

const BASE: Omit<AutoCaptureInput, "result"> = {
  isOn: true,
  isDetecting: true,
  isBusy: false,
  visible: FULL_FRAME,
};

/** Runs the steps. Gives the last state, the frame times that fired, and the last guidance. */
function run(steps: Step[], start: AutoCaptureState = NO_AUTO_CAPTURE) {
  let state = start;
  const fired: (number | null)[] = [];
  let guidance: Guidance | null = null;
  for (const step of steps) {
    const next = nextAutoCapture(state, { ...BASE, ...step });
    state = next.state;
    guidance = next.guidance;
    if (next.shouldCapture) fired.push(step.result?.timeMs ?? null);
  }
  return { state, fired, guidance };
}

/** One frame every 33 ms from `fromMs` to `toMs`, with the other inputs of `extra`. */
const frames = (
  corners: FrameQuad | null,
  fromMs: number,
  toMs: number,
  extra: Partial<Omit<AutoCaptureInput, "result">> = {},
): Step[] => {
  const list: Step[] = [];
  for (let t = fromMs; t <= toMs; t += 33) list.push({ result: result(corners, t), ...extra });
  return list;
};

describe("nextAutoCapture", () => {
  test("fires one time when the page is good, stable and sharp for the set time", () => {
    const { fired } = run(frames(PAGE, 1000, 4000));
    expect(fired).toHaveLength(1);
    const at = fired[0] ?? 0;
    expect(at - 1000).toBeGreaterThanOrEqual(STEADY_MS);
    expect(at - 1000).toBeLessThan(STEADY_MS + 34);
  });

  test("does not fire while the switch is off, and fires after the switch goes on", () => {
    expect(run(frames(PAGE, 1000, 4000, { isOn: false })).fired).toEqual([]);
    const off = run(frames(PAGE, 1000, 2000, { isOn: false }));
    const on = run(frames(PAGE, 2033, 2100), off.state);
    expect(on.fired).toEqual([2033]);
  });

  test("never fires while a page job runs or while the detection is off", () => {
    expect(run(frames(PAGE, 1000, 4000, { isBusy: true })).fired).toEqual([]);
    expect(run(frames(PAGE, 1000, 4000, { isDetecting: false })).fired).toEqual([]);
  });

  test("the detection gate starts the stable time again", () => {
    const steps = [
      ...frames(PAGE, 1000, 1500),
      { result: result(PAGE, 1533), isDetecting: false },
      ...frames(PAGE, 1566, 2300),
    ];
    // Without the gate, it would fire at about 1800.
    expect(run(steps).fired).toEqual([]);
    expect(run([...steps, ...frames(PAGE, 2333, 2400)]).fired).toEqual([2366]);
  });

  test("after a capture with the shutter, it does not fire again for the same page", () => {
    // The person presses the shutter at 1300: the job runs, then the page stays at the same place.
    const steps = [
      ...frames(PAGE, 1000, 1300),
      { result: null, isBusy: true, isDetecting: false },
      ...frames(PAGE, 3000, 6000),
    ];
    expect(run(steps).fired).toEqual([]);
  });

  test("after its own capture, it does not fire again for the same page", () => {
    const steps = [
      ...frames(PAGE, 1000, 2000),
      { result: null, isBusy: true, isDetecting: false },
      ...frames(PAGE, 3000, 6000),
    ];
    expect(run(steps).fired).toHaveLength(1);
  });

  test("fires again after the outline was absent for the re-arm time", () => {
    const first = run([
      ...frames(PAGE, 1000, 2000),
      { result: null, isBusy: true, isDetecting: false },
      ...frames(PAGE, 3000, 3200),
    ]);
    // A short absence (less than the re-arm time) does not re-arm.
    const short = run(
      [...frames(null, 3233, 3233 + REARM_ABSENT_MS - 40), ...frames(PAGE, 3800, 6000)],
      first.state,
    );
    expect(short.fired).toEqual([]);
    const long = run(
      [...frames(null, 3233, 3233 + REARM_ABSENT_MS + 40), ...frames(PAGE, 4000, 6000)],
      first.state,
    );
    expect(long.fired).toHaveLength(1);
    expect((long.fired[0] ?? 0) - 4000).toBeGreaterThanOrEqual(STEADY_MS);
  });

  test("only a continuous absence re-arms it: two short absences with an outline between do not", () => {
    const first = run([
      ...frames(PAGE, 1000, 2000),
      { result: null, isBusy: true, isDetecting: false },
      ...frames(PAGE, 3000, 3200),
    ]);
    expect(first.fired).toHaveLength(1);
    // 300 ms with no outline, the same page for 100 ms, then 300 ms with no outline again: together
    // more than the re-arm time, but each absence is shorter.
    const steps = [
      ...frames(null, 3233, 3233 + 300),
      ...frames(PAGE, 3566, 3666),
      ...frames(null, 3699, 3699 + 300),
      ...frames(PAGE, 4032, 7000),
    ];
    const after = run(steps, first.state);
    expect(after.fired).toEqual([]);
    expect(after.state.isArmed).toBe(false);
  });

  test("the order of the job start and the detection stop gives the same disarmed state", () => {
    // The page is steady and the controller is armed. Then the shutter or an import starts a job. The
    // UI thread can see "job busy" first, or "detection off" first.
    const before = frames(PAGE, 1000, 1500);
    const busyFirst = run([
      ...before,
      { result: result(PAGE, 1500), isBusy: true },
      { result: null, isBusy: true, isDetecting: false },
    ]);
    const offFirst = run([
      ...before,
      { result: result(PAGE, 1500), isDetecting: false },
      { result: null, isDetecting: false },
      { result: null, isBusy: true, isDetecting: false },
    ]);
    expect(offFirst.state).toEqual(busyFirst.state);
    expect(offFirst.state.isArmed).toBe(false);
    expect(offFirst.state.capturedCorners).toEqual(PAGE);
    // The job stops (a cancelled import or a failed capture), and the same page stays in view: no
    // photo in either order.
    const after = [{ result: null, isDetecting: false }, ...frames(PAGE, 3000, 6000)];
    expect(run(after, busyFirst.state).fired).toEqual([]);
    expect(run(after, offFirst.state).fired).toEqual([]);
  });

  test("fires again after the page moved to a different place", () => {
    const first = run([...frames(PAGE, 1000, 2000), { result: null, isBusy: true }]);
    // A move of a corner by less than the re-arm limit: no new capture.
    // The move is down: a move of the parts y by d is d x 640 pixels; the limit is 0.1 x 800 pixels.
    const near = square(0.2, 0.25 + REARM_MOVE * 0.5 * (800 / 640), 0.6, 0.5);
    expect(run(frames(near, 3000, 6000), first.state).fired).toEqual([]);
    const moved = square(0.2, 0.25 + REARM_MOVE * 1.2 * (800 / 640), 0.6, 0.5);
    const after = run(frames(moved, 3000, 6000), first.state);
    expect(after.fired).toHaveLength(1);
  });

  test("does not fire for a page that is in the frame but that the view cuts (real values)", () => {
    // A 480 x 640 frame on a view of 390 x 844 points shows the frame from x = 0.192 to x = 0.808.
    // The page is from x = 0.12 to x = 0.62: its left part is in the frame but not in the view.
    const visible: FrameArea = { left: 0.192, top: 0, right: 0.808, bottom: 1 };
    const page: FrameQuad = {
      topLeft: { x: 0.125, y: 0.22 },
      topRight: { x: 0.61, y: 0.2 },
      bottomRight: { x: 0.62, y: 0.71 },
      bottomLeft: { x: 0.12, y: 0.73 },
    };
    expect(run(frames(page, 1000, 4000, { visible })).fired).toEqual([]);
    // With the full frame in view, the same page fires: only the view stops it.
    expect(run(frames(page, 1000, 4000)).fired).toHaveLength(1);
  });

  test("does not fire for a cut, small or blurred page", () => {
    expect(run(frames(square(0.005, 0.25, 0.6, 0.5), 1000, 4000)).fired).toEqual([]);
    expect(run(frames(square(0.35, 0.35, 0.3, 0.3), 1000, 4000)).fired).toEqual([]);
    const blurred: Step[] = [];
    for (let t = 1000; t <= 4000; t += 33) blurred.push({ result: result(PAGE, t, 0.1) });
    expect(run(blurred).fired).toEqual([]);
  });
});

const last = (steps: Step[], start?: AutoCaptureState) => run(steps, start).guidance;

describe("the guidance", () => {
  test("is nothing with no page in view", () => {
    expect(last([{ result: null }])).toBeNull();
    expect(last([{ result: result(null, 1000) }])).toBeNull();
  });

  test("tells the person to move closer when the page is small", () => {
    expect(last([{ result: result(square(0.35, 0.35, 0.3, 0.3), 1000) }])).toBe("move-closer");
  });

  test("tells the person to move the phone to the side where the page is cut (real values)", () => {
    // A 480 x 640 frame on a view of 390 x 844 points shows x = 0.192 to 0.808. The page goes out of
    // the view at the left side: the phone must move left, then the page comes into the view.
    const visible: FrameArea = { left: 0.192, top: 0, right: 0.808, bottom: 1 };
    const leftCut: FrameQuad = {
      topLeft: { x: 0.125, y: 0.22 },
      topRight: { x: 0.61, y: 0.2 },
      bottomRight: { x: 0.62, y: 0.71 },
      bottomLeft: { x: 0.12, y: 0.73 },
    };
    expect(last([{ result: result(leftCut, 1000), visible }])).toBe("move-left");
    const rightCut: FrameQuad = {
      topLeft: { x: 0.38, y: 0.22 },
      topRight: { x: 0.875, y: 0.2 },
      bottomRight: { x: 0.88, y: 0.71 },
      bottomLeft: { x: 0.39, y: 0.73 },
    };
    expect(last([{ result: result(rightCut, 1000), visible }])).toBe("move-right");
    expect(last([{ result: result(square(0.2, 0.005, 0.6, 0.5), 1000) }])).toBe("move-up");
    expect(last([{ result: result(square(0.2, 0.495, 0.6, 0.5), 1000) }])).toBe("move-down");
    expect(last([{ result: result(square(0.01, 0.2, 0.98, 0.5), 1000) }])).toBe("move-back");
  });

  test("tells the person to hold still while auto-capture waits for a good page", () => {
    expect(last([{ result: result(PAGE, 1000) }])).toBe("hold-still");
    // Also when the frame is blurred: the person must hold the phone still.
    expect(last([{ result: result(PAGE, 1000, 0.1) }])).toBe("hold-still");
  });

  test("gives no hold still with the switch off or after the capture", () => {
    expect(last([{ result: result(PAGE, 1000), isOn: false }])).toBeNull();
    expect(last(frames(PAGE, 1000, 2000))).toBeNull();
  });

  test("stays for a short gap with no outline", () => {
    expect(last([{ result: result(PAGE, 1000) }, { result: result(null, 1100) }])).toBe(
      "hold-still",
    );
  });

  test("has a short imperative text for each value", () => {
    expect(guidanceText).toEqual({
      "move-closer": "Move closer",
      "move-back": "Move back",
      "move-left": "Move left",
      "move-right": "Move right",
      "move-up": "Move up",
      "move-down": "Move down",
      "hold-still": "Hold still",
    });
  });
});

describe("canTakeAutoPhoto", () => {
  const open = {
    isReady: true,
    isFocused: true,
    appState: "active",
    isStarted: true,
    isBusy: false,
  };

  test("is true while the gate of the live outline is open", () => {
    expect(canTakeAutoPhoto(open)).toBe(true);
  });

  test("is false when the app is not in the foreground at the time of the capture", () => {
    expect(canTakeAutoPhoto({ ...open, appState: "background" })).toBe(false);
    expect(canTakeAutoPhoto({ ...open, appState: "inactive" })).toBe(false);
    expect(canTakeAutoPhoto({ ...open, appState: null })).toBe(false);
  });

  test("is false when the screen is not focused, the camera is not ready or stopped, or a job runs", () => {
    expect(canTakeAutoPhoto({ ...open, isFocused: false })).toBe(false);
    expect(canTakeAutoPhoto({ ...open, isReady: false })).toBe(false);
    expect(canTakeAutoPhoto({ ...open, isStarted: false })).toBe(false);
    expect(canTakeAutoPhoto({ ...open, isBusy: true })).toBe(false);
  });
});

describe("the start after a return to the camera with pages in the batch", () => {
  test("does not fire for the page in view: the first outline is the reference", () => {
    const after = run(frames(PAGE, 1000, 6000), AUTO_CAPTURE_AFTER_RETURN);

    expect(after.fired).toEqual([]);
    expect(after.state.isArmed).toBe(false);
    expect(after.state.capturedCorners).toEqual(PAGE);
  });

  test("fires after the page was gone for the re-arm time without a break", () => {
    const steps = [
      ...frames(PAGE, 1000, 2000),
      ...frames(null, 2033, 2033 + REARM_ABSENT_MS + 40),
      ...frames(PAGE, 2700, 5000),
    ];

    expect(run(steps, AUTO_CAPTURE_AFTER_RETURN).fired).toHaveLength(1);
  });

  test("does not fire after a short absence of the page", () => {
    const steps = [
      ...frames(PAGE, 1000, 2000),
      ...frames(null, 2033, 2033 + REARM_ABSENT_MS - 40),
      ...frames(PAGE, 2600, 6000),
    ];

    expect(run(steps, AUTO_CAPTURE_AFTER_RETURN).fired).toEqual([]);
  });

  test("fires after the page moved more than the re-arm distance", () => {
    const moved = square(0.2, 0.25 + REARM_MOVE * 1.2 * (800 / 640), 0.6, 0.5);
    const steps = [...frames(PAGE, 1000, 2000), ...frames(moved, 2033, 5000)];

    expect(run(steps, AUTO_CAPTURE_AFTER_RETURN).fired).toHaveLength(1);
  });

  test("fires for the first page that comes into view after the re-arm time with no page", () => {
    const steps = [...frames(null, 1000, 1000 + REARM_ABSENT_MS + 40), ...frames(PAGE, 1600, 4000)];

    expect(run(steps, AUTO_CAPTURE_AFTER_RETURN).fired).toHaveLength(1);
  });

  test("with an empty batch it starts armed and fires for the page in view", () => {
    expect(run(frames(PAGE, 1000, 4000), NO_AUTO_CAPTURE).fired).toHaveLength(1);
  });
});

describe("autoCaptureStartsArmed", () => {
  const newCamera = { isRetake: false, hasReturned: false };
  const afterReview = { isRetake: false, hasReturned: true };

  test("a new camera starts armed only with an empty batch", () => {
    expect(autoCaptureStartsArmed({ ...newCamera, pageCount: 0 })).toBe(true);
    expect(autoCaptureStartsArmed({ ...newCamera, pageCount: 2 })).toBe(false);
  });

  test("a return from the review starts not armed, also with an empty batch", () => {
    // The person deleted the last page: that page can still be in view.
    expect(autoCaptureStartsArmed({ ...afterReview, pageCount: 0 })).toBe(false);
    expect(autoCaptureStartsArmed({ ...afterReview, pageCount: 2 })).toBe(false);
  });

  test("a retake starts armed: the person shows the page again", () => {
    expect(autoCaptureStartsArmed({ ...newCamera, isRetake: true, pageCount: 2 })).toBe(true);
    expect(autoCaptureStartsArmed({ ...newCamera, isRetake: true, pageCount: undefined })).toBe(
      true,
    );
  });

  test("gives nothing while the batch is not read", () => {
    expect(autoCaptureStartsArmed({ ...newCamera, pageCount: undefined })).toBeUndefined();
    expect(autoCaptureStartsArmed({ ...afterReview, pageCount: undefined })).toBeUndefined();
  });
});

test("the countdown stops auto-capture and guidance, even when the page is too small", () => {
  const paused = { isPaused: true, isOn: true };
  expect(run(frames(PAGE, 0, 3000, paused)).fired).toEqual([]);
  expect(run(frames(square(0.3, 0.3, 0.1), 0, 3000, paused)).guidance).toBeNull();
});

test("after a cancellation the page must stay still again before auto-capture", () => {
  const steps = frames(PAGE, 0, 3000, { isPaused: true });
  expect(run([...steps, { result: result(PAGE, 3033) }]).fired).toEqual([]);
});
