import { expect, test } from "bun:test";

import {
  FILTERS,
  autoNote,
  hasSlider,
  shadowSwitch,
  previewQueue,
  sliderLabel,
  startIntensity,
  stepIntensity,
  valueText,
} from "./filter-panel";

test("shows each filter with its name in the panel order", () => {
  expect(FILTERS.map(({ id, label }) => [id, label])).toEqual([
    ["auto", "Auto"],
    ["colour", "Colour"],
    ["greyscale", "Greyscale"],
    ["black-and-white", "Black and white"],
    ["original", "Original"],
    ["whiteboard", "Whiteboard"],
    ["faded-text", "Faded text"],
  ]);
});

test("starts Black and white at the middle of the threshold range", () => {
  expect(startIntensity("black-and-white")).toBe(0.5);
  expect(hasSlider("black-and-white")).toBe(true);
  expect(sliderLabel("black-and-white")).toBe("Threshold");
});

test("hides the slider only for Original and starts each intensity at full strength", () => {
  expect(hasSlider("original")).toBe(false);
  for (const filter of ["auto", "colour", "greyscale", "whiteboard", "faded-text"] as const) {
    expect(hasSlider(filter)).toBe(true);
    expect(startIntensity(filter)).toBe(1);
    expect(sliderLabel(filter)).toBe("Intensity");
  }
});

test("hides the shadow switch only for Original", () => {
  expect(shadowSwitch("original")).toEqual({
    visible: false,
    label: "Remove shadows",
    description: "Changes only this page.",
  });
  for (const filter of [
    "auto",
    "colour",
    "greyscale",
    "black-and-white",
    "whiteboard",
    "faded-text",
  ] as const) {
    expect(shadowSwitch(filter)).toEqual({
      visible: true,
      label: "Remove shadows",
      description: "Changes only this page.",
    });
  }
});

test("shows the nearest whole percent", () => {
  expect(valueText(0)).toBe("0 %");
  expect(valueText(0.698)).toBe("70 %");
  expect(valueText(1)).toBe("100 %");
});

test("moves ten percent for each screen reader action and stops at each end", () => {
  expect(stepIntensity(0.2, "increment")).toBe(0.3);
  expect(stepIntensity(0.8, "decrement")).toBe(0.7);
  expect(stepIntensity(0.95, "increment")).toBe(1);
  expect(stepIntensity(0.03, "decrement")).toBe(0);
});

test("shows the Auto note only for a choice from an Auto preview", () => {
  expect(autoNote("auto", undefined)).toBeNull();
  expect(autoNote("auto", "colour")).toBe("Auto uses Colour for this page.");
  expect(autoNote("auto", "greyscale")).toBe("Auto uses Greyscale for this page.");
  expect(autoNote("colour", "colour")).toBeNull();
});

test("runs one preview at a time and shows only the last request", async () => {
  const calls: number[] = [];
  const shown: number[] = [];
  const queue = previewQueue(
    async ({ intensity }) => {
      calls.push(intensity);
      return intensity;
    },
    (value) => shown.push(value),
    () => {
      throw new Error("The preview failed.");
    },
  );

  const work = queue.request({ removeShadows: true, filter: "auto", intensity: 1 });
  void queue.request({ removeShadows: true, filter: "auto", intensity: 0.9 });
  void queue.request({ removeShadows: true, filter: "colour", intensity: 0.6 });
  expect(calls).toEqual([1]);
  await work;
  expect(calls).toEqual([1, 0.6]);
  expect(shown).toEqual([0.6]);
});

test("ignores an old failure and accepts a new request after a failure", async () => {
  const events: string[] = [];
  const queue = previewQueue(
    async ({ filter }) => {
      if (filter === "auto") throw new Error("No preview.");
      return filter;
    },
    (filter) => events.push(filter),
    () => events.push("failure"),
  );

  const work = queue.request({ removeShadows: true, filter: "auto", intensity: 1 });
  void queue.request({ removeShadows: true, filter: "original", intensity: 1 });
  await work;
  await queue.request({ removeShadows: true, filter: "auto", intensity: 0.5 });
  await queue.request({ removeShadows: true, filter: "colour", intensity: 1 });
  expect(events).toEqual(["original", "failure", "colour"]);
});

test("close waits for the active preview and discards its result and the next request", async () => {
  const events: string[] = [];
  const queue = previewQueue(
    async ({ filter }) => {
      await Promise.resolve();
      events.push(filter);
    },
    () => events.push("shown"),
    () => events.push("failure"),
  );

  void queue.request({ removeShadows: true, filter: "auto", intensity: 1 });
  void queue.request({ removeShadows: true, filter: "greyscale", intensity: 1 });
  await queue.close();
  expect(events).toEqual(["auto"]);
});
