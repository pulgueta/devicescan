import { canTakeAutoPhoto } from "./auto-capture";
import type { AutoPhotoGate } from "./auto-capture";
import type { CaptureButtons } from "./ports";

export type TimerSeconds = 0 | 3 | 10;

export function nextTimer(seconds: TimerSeconds): TimerSeconds {
  return seconds === 0 ? 3 : seconds === 3 ? 10 : 0;
}

type Controls = {
  gate: () => AutoPhotoGate;
  now: () => number;
  /** Returns a function that cancels the scheduled call. */
  schedule: (run: () => void, delayMs: number) => () => void;
  takePicture: () => void;
  display: (seconds: number) => void;
  announce: (text: string, current: () => boolean) => void;
};

/** The shutter and auto-capture use the same camera gate and the same page job. */
export function shutter({ gate, now, schedule, takePicture, display, announce }: Controls) {
  let pending: (() => void) | undefined;
  let sequence = 0;
  const isCountingDown = () => pending !== undefined;
  const cancel = () => {
    if (!pending) return;
    pending();
    pending = undefined;
    display(0);
    const cancelled = ++sequence;
    announce("Timer cancelled.", () => sequence === cancelled);
  };

  const request = (seconds: TimerSeconds) => {
    if (!canTakeAutoPhoto(gate())) return;
    if (pending) return cancel();
    const start = ++sequence;
    if (seconds === 0) return takePicture();

    // Use one deadline. A late callback must not add time or speak a number that has passed.
    const end = now() + seconds * 1000;
    const left = () => Math.ceil((end - now()) / 1000);
    let shown = 0;
    const tick = () => {
      if (sequence !== start) return;
      if (!canTakeAutoPhoto(gate())) return cancel();
      const remaining = left();
      if (remaining <= 0) {
        pending = undefined;
        display(0);
        takePicture();
        return;
      }
      pending = schedule(tick, Math.max(1, end - now() - (remaining - 1) * 1000));
      if (shown === remaining) return;
      shown = remaining;
      display(remaining);
      const current = () => sequence === start && left() === remaining;
      if (remaining === seconds) announce(`Photo in ${seconds} seconds.`, current);
      else if (remaining <= 3) announce(String(remaining), current);
    };
    tick();
  };

  return {
    request,
    cancel,
    isCountingDown,
    checkCamera: () => {
      if (!canTakeAutoPhoto(gate())) cancel();
    },
    autoCapture: () => {
      if (!pending) request(0);
    },
  };
}

/** Keep the keys active during a page job. The shutter ignores the press while the job runs. */
export function connectCaptureButtons(
  buttons: CaptureButtons,
  state: {
    isFocused: boolean;
    isForeground: boolean;
    isReady: boolean;
    isStarted: boolean;
    lensOpen: boolean;
  },
  request: () => void,
) {
  if (
    state.isFocused &&
    state.isForeground &&
    state.isReady &&
    state.isStarted &&
    !state.lensOpen
  ) {
    return buttons.listen(request);
  }
  return undefined;
}
