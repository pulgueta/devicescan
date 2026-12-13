import { describe, expect, test } from "bun:test";

import type { Guidance } from "./auto-capture";
import {
  NO_SPEECH,
  QUEUED_ANNOUNCEMENT,
  SPEECH_INTERVAL_MS,
  SPEECH_SETTLE_MS,
  guidanceChanged,
  guidanceSpeaker,
  speakDue,
  speechDueAt,
} from "./guidance-speech";
import type { AnnouncementOptions, SpeechState } from "./guidance-speech";

/**
 * Plays the guidance changes `changes` (time, guidance) and runs `speakDue` at each due time, as the
 * timer of the scan screen does. Gives the spoken guidance with its time.
 */
function play(changes: [number, Guidance | null][], endMs = 20_000) {
  let state: SpeechState = NO_SPEECH;
  const spoken: [number, Guidance][] = [];
  const events = [...changes];
  let now = 0;
  while (now <= endMs) {
    const due = speechDueAt(state);
    const nextChange = events[0]?.[0] ?? Number.POSITIVE_INFINITY;
    if (due !== null && due <= nextChange && due <= endMs) {
      now = due;
      const step = speakDue(state, now);
      state = step.state;
      if (step.speak !== null) spoken.push([now, step.speak]);
    } else {
      const change = events.shift();
      if (change === undefined) break;
      now = change[0];
      state = guidanceChanged(state, change[1], now);
    }
  }
  return spoken;
}

describe("the speech rule", () => {
  test("has the set times", () => {
    expect(SPEECH_SETTLE_MS).toBe(700);
    expect(SPEECH_INTERVAL_MS).toBe(2500);
  });

  test("speaks a guidance after it stayed the same for the settle time", () => {
    expect(play([[1000, "move-closer"]])).toEqual([[1000 + SPEECH_SETTLE_MS, "move-closer"]]);
  });

  test("does not speak a guidance that changes before the settle time", () => {
    expect(
      play([
        [1000, "move-closer"],
        [1300, "move-left"],
        [1600, "hold-still"],
      ]),
    ).toEqual([[1600 + SPEECH_SETTLE_MS, "hold-still"]]);
  });

  test("does not speak the same guidance again", () => {
    expect(
      play([
        [1000, "move-closer"],
        [5000, "move-left"],
        [5200, "move-closer"],
      ]),
    ).toEqual([[1700, "move-closer"]]);
  });

  test("waits the interval after the last speech", () => {
    expect(
      play([
        [1000, "move-closer"],
        [1800, "hold-still"],
      ]),
    ).toEqual([
      [1700, "move-closer"],
      [1700 + SPEECH_INTERVAL_MS, "hold-still"],
    ]);
  });

  test("speaks nothing for no guidance, and speaks a guidance again after no page", () => {
    expect(
      play([
        [1000, "hold-still"],
        [3000, null],
        [6000, "hold-still"],
      ]),
    ).toEqual([
      [1700, "hold-still"],
      [6700, "hold-still"],
    ]);
  });

  test("a short gap with no page does not repeat the guidance", () => {
    expect(
      play([
        [1000, "hold-still"],
        [3000, null],
        [3200, "hold-still"],
      ]),
    ).toEqual([[1700, "hold-still"]]);
  });

  test("has nothing due with no change", () => {
    expect(speechDueAt(NO_SPEECH)).toBeNull();
    expect(speakDue(NO_SPEECH, 5000)).toEqual({ state: NO_SPEECH, speak: null });
  });

  test("speaks nothing before the due time", () => {
    const state = guidanceChanged(NO_SPEECH, "move-up", 1000);
    expect(speakDue(state, 1000 + SPEECH_SETTLE_MS - 1).speak).toBeNull();
    expect(speakDue(state, 1000 + SPEECH_SETTLE_MS).speak).toBe("move-up");
  });
});

/** A fake clock with one timer, as `setTimeout` and `clearTimeout`. */
function fakeTimers() {
  let now = 0;
  let timer: { at: number; run: () => void } | null = null;
  return {
    now: () => now,
    setTimer: (run: () => void, delayMs: number) => {
      timer = { at: now + delayMs, run };
      return 1;
    },
    clearTimer: () => {
      timer = null;
    },
    advanceTo(ms: number) {
      while (timer !== null && timer.at <= ms) {
        const due: { at: number; run: () => void } = timer;
        timer = null;
        now = due.at;
        due.run();
      }
      now = ms;
    },
  };
}

describe("guidanceSpeaker", () => {
  test("queues each guidance after the current speech of the screen reader", () => {
    const timers = fakeTimers();
    const calls: [string, AnnouncementOptions][] = [];
    const speaker = guidanceSpeaker({
      speak: (text, options) => calls.push([text, options]),
      ...timers,
    });
    speaker.change("hold-still");
    timers.advanceTo(SPEECH_SETTLE_MS);
    expect(calls).toEqual([["Hold still", { queue: true }]]);
    expect(QUEUED_ANNOUNCEMENT).toEqual({ queue: true });
  });

  test("speaks the text of a guidance after the settle time, one time", () => {
    const timers = fakeTimers();
    const spoken: string[] = [];
    const speaker = guidanceSpeaker({ speak: (text) => spoken.push(text), ...timers });
    speaker.change("move-left");
    timers.advanceTo(SPEECH_SETTLE_MS - 1);
    expect(spoken).toEqual([]);
    timers.advanceTo(SPEECH_SETTLE_MS);
    expect(spoken).toEqual(["Move left"]);
    speaker.change("move-left");
    timers.advanceTo(10_000);
    expect(spoken).toEqual(["Move left"]);
  });

  test("speaks only the last of fast changes, and nothing after the stop", () => {
    const timers = fakeTimers();
    const spoken: string[] = [];
    const speaker = guidanceSpeaker({ speak: (text) => spoken.push(text), ...timers });
    speaker.change("move-left");
    timers.advanceTo(300);
    speaker.change("hold-still");
    timers.advanceTo(300 + SPEECH_SETTLE_MS);
    expect(spoken).toEqual(["Hold still"]);
    speaker.change("move-up");
    speaker.stop();
    timers.advanceTo(20_000);
    expect(spoken).toEqual(["Hold still"]);
  });
});
