import { guidanceText } from "./auto-capture";
import type { Guidance } from "./auto-capture";

// The rate rule of the spoken guidance (F16). The screen reader speaks a guidance only when it
// changes, after it stayed the same for a short time, and not more often than a set interval. Thus
// the person hears short, calm guidance, not a new word for each camera frame.

/** A guidance must stay the same for this time (milliseconds) before the screen reader speaks it. */
export const SPEECH_SETTLE_MS = 700;

/** The shortest time (milliseconds) from one spoken guidance to the next. */
export const SPEECH_INTERVAL_MS = 2500;

/** The options of a spoken announcement (`AccessibilityInfo.announceForAccessibilityWithOptions`). */
export type AnnouncementOptions = { queue: boolean };

/**
 * Each announcement of the scan screen waits until the screen reader stops what it speaks, thus it
 * does not interrupt VoiceOver. On iOS, React Native 0.88.1 sets the speech attribute
 * `UIAccessibilitySpeechAttributeQueueAnnouncement` for `queue`. On Android it ignores the options
 * and makes the same announcement as `announceForAccessibility`.
 */
export const QUEUED_ANNOUNCEMENT: AnnouncementOptions = { queue: true };

export type SpeechState = {
  /** The current guidance, and the time when it started. */
  pending: Guidance | null;
  pendingSinceMs: number;
  /** The last guidance that the rule gave (`null` after a time with no guidance), and its time. */
  spoken: Guidance | null;
  spokenAtMs: number;
};

export const NO_SPEECH: SpeechState = {
  pending: null,
  pendingSinceMs: 0,
  spoken: null,
  spokenAtMs: Number.NEGATIVE_INFINITY,
};

/** The state after the guidance changed to `guidance` at `nowMs`. */
export function guidanceChanged(
  state: SpeechState,
  guidance: Guidance | null,
  nowMs: number,
): SpeechState {
  if (guidance === state.pending) return state;
  return { ...state, pending: guidance, pendingSinceMs: nowMs };
}

/**
 * The time when the current guidance is due, or `null` when nothing is due. No guidance is due
 * (silently) after the settle time: then the next guidance is spoken also when it is the same as
 * before the time with no page.
 */
export function speechDueAt(state: SpeechState): number | null {
  if (state.pending === state.spoken) return null;
  const settled = state.pendingSinceMs + SPEECH_SETTLE_MS;
  if (state.pending === null) return settled;
  return Math.max(settled, state.spokenAtMs + SPEECH_INTERVAL_MS);
}

/** At `nowMs`: the guidance to speak now (`speak`), or `null`, and the next state. */
export function speakDue(
  state: SpeechState,
  nowMs: number,
): { state: SpeechState; speak: Guidance | null } {
  const due = speechDueAt(state);
  if (due === null || nowMs < due) return { state, speak: null };
  return {
    state: {
      ...state,
      spoken: state.pending,
      spokenAtMs: state.pending === null ? state.spokenAtMs : nowMs,
    },
    speak: state.pending,
  };
}

/**
 * Speaks the guidance with the rate rule above. `change` takes each new guidance; a timer speaks it
 * when it is due, with `QUEUED_ANNOUNCEMENT`. `stop` clears the timer (call it when the screen
 * closes). The scan screen gives a `speak` that speaks only while a screen reader is on.
 */
export function guidanceSpeaker<Timer>({
  speak,
  now,
  setTimer,
  clearTimer,
}: {
  speak: (text: string, options: AnnouncementOptions) => void;
  now: () => number;
  setTimer: (run: () => void, delayMs: number) => Timer;
  clearTimer: (timer: Timer | undefined) => void;
}) {
  let state = NO_SPEECH;
  let timer: Timer | undefined;

  const schedule = () => {
    clearTimer(timer);
    const due = speechDueAt(state);
    if (due === null) return;
    timer = setTimer(
      () => {
        const step = speakDue(state, now());
        state = step.state;
        if (step.speak !== null) speak(guidanceText[step.speak], QUEUED_ANNOUNCEMENT);
        schedule();
      },
      Math.max(0, due - now()),
    );
  };

  return {
    change: (guidance: Guidance | null) => {
      state = guidanceChanged(state, guidance, now());
      schedule();
    },
    stop: () => {
      clearTimer(timer);
      state = NO_SPEECH;
    },
  };
}
