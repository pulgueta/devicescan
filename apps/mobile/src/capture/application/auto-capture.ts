import type { FrameArea, FrameOutline, FrameQuad } from "../domain/frame-outline";
import { NO_STEADY_PAGE, isReadyToCapture, nextSteadyPage, pageFit } from "../domain/steady-page";
import type { SteadyPage, ViewSide } from "../domain/steady-page";
import { shouldDetectOutline } from "./live-outline";

// The auto-capture controller (F01) and the guidance for the person (F16). The UI thread runs
// `nextAutoCapture` for each detector result and for each change of the other inputs: each function
// has the "worklet" directive. It only decides. The capture itself is the function of the shutter on
// the JavaScript thread, and the one-job rule of `page-jobs.ts` stays the only guard for the jobs.

/**
 * After a capture, a frame with no outline for this time (milliseconds, camera clock) lets the
 * controller fire again. It is longer than the hold time of the outline (300 ms), thus a detector
 * that misses some frames does not cause a second photo of the same page.
 */
export const REARM_ABSENT_MS = 500;

/**
 * After a capture, a corner that moves more than this part of the frame diagonal from its position at
 * the capture lets the controller fire again: a different page, or the same page at a different place.
 */
export const REARM_MOVE = 0.1;

/** The short guidance for the person. */
export type Guidance =
  | "move-closer"
  | "move-back"
  | "move-left"
  | "move-right"
  | "move-up"
  | "move-down"
  | "hold-still";

/** The text of each guidance: short imperative lines (ASD-STE100). */
export const guidanceText: Record<Guidance, string> = {
  "move-closer": "Move closer",
  "move-back": "Move back",
  "move-left": "Move left",
  "move-right": "Move right",
  "move-up": "Move up",
  "move-down": "Move down",
  "hold-still": "Hold still",
};

export type AutoCaptureInput = {
  isPaused?: boolean;
  /** The last detector result, or `null` when there is none (for example after a stop). */
  result: FrameOutline | null;
  /** The auto-capture switch. */
  isOn: boolean;
  /** The detection gate (`isDetecting` of the live outline). */
  isDetecting: boolean;
  /** True while a page job runs (a capture with the shutter or auto-capture, or an import). */
  isBusy: boolean;
  /** The part of the frame that the view shows (`visibleArea`). */
  visible: FrameArea;
};

export type AutoCaptureState = {
  steady: SteadyPage;
  /** False after a capture, until the re-arm rule is true. */
  isArmed: boolean;
  /** The corners at the last capture (for the re-arm rule), and the size of their frame. */
  capturedCorners: FrameQuad | null;
  capturedWidth: number;
  capturedHeight: number;
  /** The frame time of the first frame with no outline after a capture, or `null`. */
  absentSinceMs: number | null;
  /**
   * The reference corners of the stability rule when the detection stopped, and the size of their
   * frame. A job start can come after the detection stop: then it uses these corners for the re-arm
   * rule. Thus the order of the two changes on the UI thread does not change the result.
   */
  heldCorners: FrameQuad | null;
  heldWidth: number;
  heldHeight: number;
  wasBusy: boolean;
  /**
   * True after a return to the camera with pages in the batch, until the first outline: that outline
   * becomes the reference of the re-arm rule (`capturedCorners`).
   */
  needsReference: boolean;
};

export const NO_AUTO_CAPTURE: AutoCaptureState = {
  steady: NO_STEADY_PAGE,
  isArmed: true,
  capturedCorners: null,
  capturedWidth: 0,
  capturedHeight: 0,
  absentSinceMs: null,
  heldCorners: null,
  heldWidth: 0,
  heldHeight: 0,
  wasBusy: false,
  needsReference: false,
};

/**
 * The start when the scan screen gets the focus with one page or more in the batch: not armed. The
 * page in view can be a page of the batch. The first outline is the reference, and the re-arm rule
 * applies to it (the page is gone for `REARM_ABSENT_MS` or moves more than `REARM_MOVE`). Also the
 * start after a return from the review with an empty batch (`autoCaptureStartsArmed`).
 */
export const AUTO_CAPTURE_AFTER_RETURN: AutoCaptureState = {
  ...NO_AUTO_CAPTURE,
  isArmed: false,
  needsReference: true,
};

/**
 * True when auto-capture starts armed as the scan screen gets the focus (`NO_AUTO_CAPTURE`), false
 * when it starts not armed (`AUTO_CAPTURE_AFTER_RETURN`). A retake starts armed: the person shows the
 * page again. A return from the review starts not armed, with pages in the batch or with none: the
 * page in view can be a page of the batch, or the page that the person just deleted. A camera that
 * opens new starts armed only with an empty batch. `undefined` while the batch is not read.
 */
export function autoCaptureStartsArmed({
  isRetake,
  pageCount,
  hasReturned,
}: {
  isRetake: boolean;
  /** `undefined` while the batch is not read. */
  pageCount: number | undefined;
  /** True after the screen lost the focus and got it again. */
  hasReturned: boolean;
}): boolean | undefined {
  if (isRetake) return true;
  if (pageCount === undefined) return undefined;
  return !hasReturned && pageCount === 0;
}

export type AutoCaptureStep = {
  state: AutoCaptureState;
  /** True one time: take the photo now, with the function of the shutter. */
  shouldCapture: boolean;
  /** The guidance to show and to speak, or `null` for no guidance. */
  guidance: Guidance | null;
};

function hasMoved(state: AutoCaptureState, result: FrameOutline): boolean {
  "worklet";
  const captured = state.capturedCorners;
  const corners = result.corners;
  if (captured === null || corners === null) return true;
  const width = result.frameWidth;
  const height = result.frameHeight;
  if (state.capturedWidth !== width || state.capturedHeight !== height) return true;
  const limit = REARM_MOVE * Math.hypot(width, height);
  const far = (a: FrameQuad[keyof FrameQuad], b: FrameQuad[keyof FrameQuad]) =>
    Math.hypot((a.x - b.x) * width, (a.y - b.y) * height) > limit;
  return (
    far(captured.topLeft, corners.topLeft) ||
    far(captured.topRight, corners.topRight) ||
    far(captured.bottomRight, corners.bottomRight) ||
    far(captured.bottomLeft, corners.bottomLeft)
  );
}

/** The re-arm rule: after a capture, the outline was absent for a time or moved. */
function rearmed(state: AutoCaptureState, result: FrameOutline): AutoCaptureState {
  "worklet";
  if (state.isArmed) return state;
  if (state.needsReference && result.corners !== null) {
    return {
      ...state,
      needsReference: false,
      capturedCorners: result.corners,
      capturedWidth: result.frameWidth,
      capturedHeight: result.frameHeight,
      absentSinceMs: null,
    };
  }
  if (result.corners === null) {
    const since =
      state.absentSinceMs === null || result.timeMs < state.absentSinceMs
        ? result.timeMs
        : state.absentSinceMs;
    if (result.timeMs - since >= REARM_ABSENT_MS) {
      return {
        ...state,
        isArmed: true,
        capturedCorners: null,
        absentSinceMs: null,
        needsReference: false,
      };
    }
    return { ...state, absentSinceMs: since };
  }
  if (hasMoved(state, result)) {
    return { ...state, isArmed: true, capturedCorners: null, absentSinceMs: null };
  }
  return { ...state, absentSinceMs: null };
}

const MOVE_TO: Record<ViewSide, Guidance> = {
  left: "move-left",
  right: "move-right",
  top: "move-up",
  bottom: "move-down",
};

function guidanceFor(
  corners: FrameQuad | null,
  visible: FrameArea,
  holdStill: boolean,
): Guidance | null {
  "worklet";
  if (corners === null) return null;
  const fit = pageFit(corners, visible);
  if (fit.kind === "too-large") return "move-back";
  if (fit.kind === "small") return "move-closer";
  // The page goes out of the view at this side: the phone must move to the same side, then the page
  // comes into the view.
  if (fit.kind === "cut") return MOVE_TO[fit.side];
  return holdStill ? "hold-still" : null;
}

/**
 * The next state of auto-capture. It fires (`shouldCapture`) only when the switch is on, the
 * controller is armed, a page job does not run, the detection is on, and the stability rule is true
 * (`isReadyToCapture`). It fires one time. After a capture (its own or with the shutter: each page
 * job), it fires again only when the outline was absent for `REARM_ABSENT_MS` or moved more than
 * `REARM_MOVE`.
 */
export function nextAutoCapture(state: AutoCaptureState, input: AutoCaptureInput): AutoCaptureStep {
  "worklet";
  if (input.isBusy) {
    // A page job runs: no capture now, and not again for the same page after it. The page is the
    // reference of the stability rule, or the reference that was kept when the detection stopped
    // first.
    const steady = state.steady;
    const captured = state.wasBusy
      ? state
      : steady.reference !== null
        ? {
            ...state,
            capturedCorners: steady.reference,
            capturedWidth: steady.frameWidth,
            capturedHeight: steady.frameHeight,
          }
        : state.heldCorners !== null
          ? {
              ...state,
              capturedCorners: state.heldCorners,
              capturedWidth: state.heldWidth,
              capturedHeight: state.heldHeight,
            }
          : state;
    return {
      state: {
        ...captured,
        isArmed: false,
        absentSinceMs: null,
        steady: NO_STEADY_PAGE,
        heldCorners: null,
        heldWidth: 0,
        heldHeight: 0,
        wasBusy: true,
        needsReference: false,
      },
      shouldCapture: false,
      guidance: null,
    };
  }
  const result = input.result;
  if (!input.isDetecting || result === null) {
    // The stability rule starts again, but the reference stays for a job that starts after this.
    const held =
      state.steady.reference !== null
        ? {
            heldCorners: state.steady.reference,
            heldWidth: state.steady.frameWidth,
            heldHeight: state.steady.frameHeight,
          }
        : {};
    return {
      state: { ...state, ...held, steady: NO_STEADY_PAGE, wasBusy: false },
      shouldCapture: false,
      guidance: null,
    };
  }

  // Keep the current page for a timed photo, but do not count the pause as hold time.
  const steady = nextSteadyPage(input.isPaused ? NO_STEADY_PAGE : state.steady, result);
  let next: AutoCaptureState = rearmed(
    { ...state, steady, heldCorners: null, heldWidth: 0, heldHeight: 0, wasBusy: false },
    result,
  );
  const shouldCapture =
    !input.isPaused &&
    input.isOn &&
    next.isArmed &&
    isReadyToCapture(steady, result, input.visible);
  if (shouldCapture) {
    next = {
      ...next,
      isArmed: false,
      capturedCorners: result.corners,
      capturedWidth: result.frameWidth,
      capturedHeight: result.frameHeight,
      absentSinceMs: null,
    };
  }
  // In the hold time after the last outline, the guidance stays with the last outline.
  const corners = result.corners ?? steady.reference;
  const guidance = input.isPaused
    ? null
    : guidanceFor(corners, input.visible, input.isOn && next.isArmed);
  return { state: next, shouldCapture, guidance };
}

/** The inputs of the detection gate at the time when the automatic capture takes the photo. */
export type AutoPhotoGate = {
  /** The camera state is `ready`. */
  isReady: boolean;
  /** The scan screen is focused. */
  isFocused: boolean;
  /**
   * The app state at this time (`AppState.currentState`): the app is in the foreground only at
   * "active". React Native can give `null` or `undefined` when the state is not known yet.
   */
  appState: string | null | undefined;
  /** The camera has started. */
  isStarted: boolean;
  /** A page job runs. */
  isBusy: boolean;
};

/**
 * True when the automatic capture can take the photo now. The controller fires on the UI thread, and
 * the JavaScript thread takes the photo some time later. In that time the app can go to the
 * background, the screen can lose the focus, or the camera can stop: then the photo can fail and the
 * person sees an error. Thus the capture checks the gate of the live outline (`shouldDetectOutline`)
 * again immediately before it takes the photo. The app state is read at that time, because the React
 * state of the screen can be one render late. The shutter checks the same gate before each photo.
 */
export function canTakeAutoPhoto(gate: AutoPhotoGate): boolean {
  return shouldDetectOutline({
    isReady: gate.isReady,
    isActive: gate.isFocused && gate.appState === "active",
    isStarted: gate.isStarted,
    isBusy: gate.isBusy,
  });
}
