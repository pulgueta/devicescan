import { expect, mock, test } from "bun:test";

let change: ((enabled: boolean) => void) | undefined;
void mock.module("react-native", () => ({
  AccessibilityInfo: {
    isReduceMotionEnabled: () => Promise.resolve(false),
    addEventListener: (event: string, listener: (enabled: boolean) => void) => {
      expect(event).toBe("reduceMotionChanged");
      change = listener;
      return {
        remove: () => {
          change = undefined;
        },
      };
    },
  },
}));

const { watchReduceMotion } = await import("./use-reduce-motion");

test("reads the setting and follows changes in both directions", async () => {
  const values: boolean[] = [];
  const stop = watchReduceMotion((enabled) => values.push(enabled));
  await Promise.resolve();
  change?.(true);
  change?.(false);
  stop();
  expect(values).toEqual([false, true, false]);
  expect(change).toBeUndefined();
});

test("a late first read does not replace a newer setting", async () => {
  const values: boolean[] = [];
  const stop = watchReduceMotion((enabled) => values.push(enabled));
  change?.(true);
  await Promise.resolve();
  stop();
  expect(values).toEqual([true]);
});

test("a late first read does not update a screen after it closes", async () => {
  const values: boolean[] = [];
  const stop = watchReduceMotion((enabled) => values.push(enabled));
  stop();
  await Promise.resolve();
  expect(values).toEqual([]);
});
