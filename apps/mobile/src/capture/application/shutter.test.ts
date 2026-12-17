import { expect, test } from "bun:test";

import { connectCaptureButtons, nextTimer, shutter } from "./shutter";

function camera() {
  let now = 0;
  const gate = {
    isFocused: true,
    isReady: true,
    isStarted: true,
    isBusy: false,
    appState: "active",
  };
  const photos: number[] = [];
  const spoken: [number, string][] = [];
  const shown: number[] = [];
  const checks: (() => boolean)[] = [];
  let pending: { due: number; run: () => void } | undefined;
  const control = shutter({
    gate: () => gate,
    now: () => now,
    schedule: (run, delay) => {
      pending = { due: now + delay, run };
      return () => {
        pending = undefined;
      };
    },
    takePicture: () => photos.push(now),
    display: (seconds) => shown.push(seconds),
    announce: (text, current) => {
      spoken.push([now, text]);
      checks.push(current);
    },
  });
  const advance = (time: number, late = false) => {
    while (pending && pending.due <= time) {
      const event = pending;
      pending = undefined;
      now = late ? time : event.due;
      event.run();
    }
    now = time;
  };
  return { gate, control, advance, photos, spoken, shown, checks };
}

test("the timer goes from Off to 3 to 10 seconds and back to Off", () => {
  expect([nextTimer(0), nextTimer(3), nextTimer(10)]).toEqual([3, 10, 0]);
});

test("Off takes one photo at once", () => {
  const { control, photos, spoken } = camera();
  control.request(0);
  expect(photos).toEqual([0]);
  expect(spoken).toEqual([]);
});

for (const seconds of [3, 10] as const) {
  test(`the ${seconds} second timer takes one photo at the end and announces only the last numbers`, () => {
    const { control, photos, spoken, advance, shown } = camera();
    control.request(seconds);
    const end = seconds * 1000;
    advance(end - 1);
    expect(photos).toEqual([]);
    advance(end + 5000);
    expect(photos).toEqual([end]);
    expect(shown).toEqual(seconds === 3 ? [3, 2, 1, 0] : [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(spoken).toEqual(
      seconds === 3
        ? [
            [0, "Photo in 3 seconds."],
            [1000, "2"],
            [2000, "1"],
          ]
        : [
            [0, "Photo in 10 seconds."],
            [7000, "3"],
            [8000, "2"],
            [9000, "1"],
          ],
    );
  });
}

test("the next request cancels the countdown", () => {
  const { control, photos, advance, spoken, shown } = camera();
  control.request(3);
  advance(500);
  control.request(3);
  advance(5000);
  expect(photos).toEqual([]);
  expect(shown).toEqual([3, 0]);
  expect(spoken).toEqual([
    [0, "Photo in 3 seconds."],
    [500, "Timer cancelled."],
  ]);
});

for (const change of [{ isFocused: false }, { appState: "background" }, { isStarted: false }]) {
  test(`a camera state change cancels at once: ${JSON.stringify(change)}`, () => {
    const { control, gate, photos, advance, spoken } = camera();
    control.request(3);
    advance(200);
    Object.assign(gate, change);
    control.checkCamera();
    expect(spoken.at(-1)).toEqual([200, "Timer cancelled."]);
    advance(4000);
    expect(photos).toEqual([]);
  });
}

test("a job blocks a new request, with or without the timer", () => {
  const { control, gate, photos, shown } = camera();
  gate.isBusy = true;
  control.request(3);
  control.request(0);
  expect(photos).toEqual([]);
  expect(shown).toEqual([]);
  gate.isBusy = false;
  control.request(0);
  expect(photos).toEqual([0]);
});

test("auto-capture waits during a countdown but does not use the timer", () => {
  const { control, photos, advance } = camera();
  control.request(3);
  control.autoCapture();
  expect(photos).toEqual([]);
  advance(3000);
  expect(photos).toEqual([3000]);
  advance(6000);
  control.autoCapture();
  expect(photos).toEqual([3000, 6000]);
});

test("a late callback skips past numbers and a slow screen reader check cannot speak them", () => {
  const { control, advance, checks, spoken, photos } = camera();
  control.request(10);
  advance(7000);
  expect(checks[1]?.()).toBe(true);
  advance(9500, true);
  expect(checks[1]?.()).toBe(false);
  expect(spoken).toEqual([
    [0, "Photo in 10 seconds."],
    [7000, "3"],
    [9500, "1"],
  ]);
  advance(10000);
  expect(checks[2]?.()).toBe(false);
  expect(photos).toEqual([10000]);
});

test("checks the foreground again at the deadline", () => {
  const { control, gate, photos, advance, spoken } = camera();
  control.request(3);
  advance(2999);
  gate.appState = "background";
  advance(3000);
  expect(photos).toEqual([]);
  expect(spoken.at(-1)).toEqual([3000, "Timer cancelled."]);
});

const running = {
  isFocused: true,
  isForeground: true,
  isReady: true,
  isStarted: true,
  lensOpen: false,
};

function volumeKeys() {
  let press: (() => void) | undefined;
  return {
    listen(request: () => void) {
      press = request;
      return () => {
        press = undefined;
      };
    },
    press: () => press?.(),
    active: () => press !== undefined,
  };
}

test("the volume keys control only the running camera until the screen closes", () => {
  const buttons = volumeKeys();
  for (const change of [
    { isFocused: false },
    { isForeground: false },
    { isReady: false },
    { isStarted: false },
    { lensOpen: true },
  ]) {
    connectCaptureButtons(buttons, { ...running, ...change }, () => {});
    expect(buttons.active()).toBe(false);
  }
  const close = connectCaptureButtons(buttons, running, () => {});
  expect(buttons.active()).toBe(true);
  close?.();
  expect(buttons.active()).toBe(false);
});

test("a volume key uses the current timer and a second press cancels it", () => {
  const { control, photos, advance, shown } = camera();
  const buttons = volumeKeys();
  let seconds: 0 | 3 | 10 = 0;
  connectCaptureButtons(buttons, running, () => control.request(seconds));
  buttons.press();
  seconds = 10;
  buttons.press();
  expect(shown).toEqual([10]);
  buttons.press();
  advance(10000);
  expect(shown).toEqual([10, 0]);
  expect(photos).toEqual([0]);
});

test("a volume key does not take a photo or start a timer during a page job", () => {
  const { gate, control, photos, shown } = camera();
  const buttons = volumeKeys();
  gate.isBusy = true;
  for (const seconds of [0, 3] as const) {
    const close = connectCaptureButtons(buttons, running, () => control.request(seconds));
    expect(buttons.active()).toBe(true);
    buttons.press();
    close?.();
  }
  expect(photos).toEqual([]);
  expect(shown).toEqual([]);
});
