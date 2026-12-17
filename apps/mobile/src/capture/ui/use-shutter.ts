import { useLayoutEffect, useState } from "react";
import { AppState } from "react-native";

import type { AutoPhotoGate } from "../application/auto-capture";
import { nextTimer, shutter } from "../application/shutter";
import type { TimerSeconds } from "../application/shutter";
import { speakWithScreenReader } from "./use-auto-capture";

type Camera = Omit<AutoPhotoGate, "appState" | "isBusy"> & {
  isRunning: () => boolean;
  takePicture: () => void;
};

/** Keep the timer for this screen. Read the current camera and app state at each tick. */
export function useShutter(camera: Camera) {
  const [seconds, setSeconds] = useState<TimerSeconds>(0);
  const [remaining, display] = useState(0);
  const [control] = useState(() => {
    let latest = camera;
    let timerSeconds = seconds;
    const controller = shutter({
      gate: () => ({ ...latest, isBusy: latest.isRunning(), appState: AppState.currentState }),
      now: () => performance.now(),
      schedule: (run, delay) => {
        const timer = setTimeout(run, delay);
        return () => clearTimeout(timer);
      },
      takePicture: () => latest.takePicture(),
      display,
      announce: (text, current) => void speakWithScreenReader(text, { queue: false }, current),
    });
    return {
      ...controller,
      // The shutter and the volume keys use the same function, also after a timer change.
      request: () => controller.request(timerSeconds),
      update: (next: Camera, timer: TimerSeconds) => {
        timerSeconds = timer;
        latest = next;
        controller.checkCamera();
      },
      close: () => {
        latest = { ...latest, isReady: false };
        controller.cancel();
      },
      canSpeak: () => latest.isReady && !controller.isCountingDown(),
    };
  });
  useLayoutEffect(() => {
    control.update(camera, seconds);
  }, [camera, control, seconds]);
  useLayoutEffect(() => control.close, [control]);

  return {
    seconds,
    remaining,
    cycle: () => setSeconds(nextTimer),
    request: control.request,
    cancel: control.cancel,
    autoCapture: control.autoCapture,
    canSpeak: control.canSpeak,
  };
}
