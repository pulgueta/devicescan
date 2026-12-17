import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useAnimatedReaction, useSharedValue } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { getAutoCaptureSetting, setAutoCaptureSetting } from "@/composition-root";

import {
  AUTO_CAPTURE_AFTER_RETURN,
  NO_AUTO_CAPTURE,
  nextAutoCapture,
} from "../application/auto-capture";
import type { Guidance } from "../application/auto-capture";
import { AUTO_CAPTURE_AT_START } from "../application/auto-capture-setting";
import { guidanceSpeaker } from "../application/guidance-speech";
import type { AnnouncementOptions } from "../application/guidance-speech";
import { FULL_FRAME, visibleArea } from "../application/live-outline";
import type { FrameOutline, Size } from "../application/live-outline";

/**
 * The kept auto-capture switch. `isOn` is `undefined` until the setting is read: auto-capture does
 * not fire before that.
 */
export function useAutoCaptureSetting() {
  const [isOn, setIsOn] = useState<boolean>();

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const value = await getAutoCaptureSetting();
      if (isCurrent) setIsOn(value);
    };
    void load();
    return () => {
      isCurrent = false;
    };
  }, []);

  const toggle = () => {
    const next = !(isOn ?? AUTO_CAPTURE_AT_START);
    setIsOn(next);
    setAutoCaptureSetting(next).catch((error: unknown) => {
      // The switch still applies in this session.
      if (__DEV__) console.warn(`AUTO_CAPTURE setting not kept: ${String(error)}`);
    });
  };

  return { isOn, toggle };
}

/**
 * Speaks the text only while a screen reader (VoiceOver or TalkBack) is on. With the queue option,
 * the text does not interrupt what VoiceOver reads.
 */
export async function speakWithScreenReader(
  text: string,
  options: AnnouncementOptions,
  current: () => boolean,
) {
  try {
    if ((await AccessibilityInfo.isScreenReaderEnabled()) && current()) {
      AccessibilityInfo.announceForAccessibilityWithOptions(text, options);
    }
  } catch {
    // No speech: the hint pill still shows the guidance.
  }
}

/**
 * Auto-capture and the guidance of the scan screen. The UI thread runs the controller
 * (`nextAutoCapture`) for each detector result in `outline` and for each change of the other inputs.
 * When it fires, the JavaScript thread calls `onCapture` (the function of the shutter) one time.
 * The JavaScript thread gets the guidance only when it changes: the hint pill shows it, and a screen
 * reader speaks it with the rate rule (`guidanceSpeaker`). `isHolding` is true on the UI thread while
 * the guidance is "Hold still" (the outline then has a thicker edge).
 *
 * Each time the screen gets the focus, the controller starts again: armed or not armed
 * (`AUTO_CAPTURE_AFTER_RETURN`), as `startsArmed` gives (`autoCaptureStartsArmed`). It does not fire
 * while the batch is not read.
 */
export function useAutoCapture({
  outline,
  isDetecting,
  view,
  isOn,
  isBusy,
  isPaused,
  canSpeak,
  isFocused,
  startsArmed,
  onCapture,
}: {
  outline: SharedValue<FrameOutline | null>;
  isDetecting: SharedValue<boolean>;
  /** The size of the camera preview view. */
  view: SharedValue<Size>;
  isOn: boolean;
  isBusy: boolean;
  isPaused: boolean;
  canSpeak: () => boolean;
  isFocused: boolean;
  /** From `autoCaptureStartsArmed`. `undefined` while the batch is not read. */
  startsArmed: boolean | undefined;
  onCapture: () => void;
}): { guidance: Guidance | null; isHolding: SharedValue<boolean> } {
  const isOnValue = useSharedValue(isOn && startsArmed !== undefined);
  const paused = useSharedValue(isPaused);
  const isBusyValue = useSharedValue(isBusy);
  useEffect(() => {
    isOnValue.set(isOn && startsArmed !== undefined);
  }, [isOn, startsArmed, isOnValue]);
  useEffect(() => {
    isBusyValue.set(isBusy);
  }, [isBusy, isBusyValue]);

  const state = useSharedValue(NO_AUTO_CAPTURE);
  // A start when the screen gets the focus, and when `startsArmed` changes (a new camera: the batch
  // changes from empty to one page or more). After a page job the controller is already not armed
  // for the page in view, thus a start after the first page gives the same result.
  useEffect(() => {
    if (!isFocused || startsArmed === undefined) return;
    state.set(startsArmed ? NO_AUTO_CAPTURE : AUTO_CAPTURE_AFTER_RETURN);
  }, [isFocused, startsArmed, state]);
  const lastGuidance = useSharedValue<Guidance | null>(null);
  const isHolding = useSharedValue(false);
  const [guidance, setGuidance] = useState<Guidance | null>(null);

  // The UI thread calls `capture`, which stays the same function. It calls the newest `onCapture`.
  const captureRef = useRef(onCapture);
  useEffect(() => {
    captureRef.current = onCapture;
  }, [onCapture]);
  const capture = useCallback(() => captureRef.current(), []);

  const [speaker] = useState(() =>
    guidanceSpeaker({
      speak: (text, options) => void speakWithScreenReader(text, options, canSpeak),
      now: () => performance.now(),
      setTimer: (run, delayMs) => setTimeout(run, delayMs),
      clearTimer: (timer) => clearTimeout(timer),
    }),
  );
  useLayoutEffect(() => {
    paused.set(isPaused);
    if (isPaused) speaker.stop();
  }, [isPaused, paused, speaker]);
  useEffect(() => () => speaker.stop(), [speaker]);
  const onGuidance = useCallback(
    (next: Guidance | null) => {
      setGuidance(next);
      if (canSpeak()) speaker.change(next);
    },
    [canSpeak, speaker],
  );

  useAnimatedReaction(
    () => ({
      result: outline.get(),
      isDetecting: isDetecting.get(),
      isOn: isOnValue.get(),
      isBusy: isBusyValue.get(),
      isPaused: paused.get(),
      view: view.get(),
    }),
    (input) => {
      const result = input.result;
      const visible = result
        ? visibleArea({ width: result.frameWidth, height: result.frameHeight }, input.view)
        : FULL_FRAME;
      const step = nextAutoCapture(state.get(), { ...input, visible });
      state.set(step.state);
      const holding = step.guidance === "hold-still";
      if (holding !== isHolding.get()) isHolding.set(holding);
      if (step.shouldCapture) scheduleOnRN(capture);
      if (step.guidance !== lastGuidance.get()) {
        lastGuidance.set(step.guidance);
        scheduleOnRN(onGuidance, step.guidance);
      }
    },
  );

  return { guidance, isHolding };
}
