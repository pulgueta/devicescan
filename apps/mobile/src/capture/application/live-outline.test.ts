import { describe, expect, test } from "bun:test";

import { shouldDetectOutline } from "./live-outline";

describe("shouldDetectOutline", () => {
  const on = { isReady: true, isActive: true, isStarted: true, isBusy: false };

  test("detects while the camera shows its image and no photo is in work", () => {
    expect(shouldDetectOutline(on)).toBe(true);
  });

  test("each condition alone stops the detection", () => {
    expect(shouldDetectOutline({ ...on, isReady: false })).toBe(false);
    expect(shouldDetectOutline({ ...on, isActive: false })).toBe(false);
    expect(shouldDetectOutline({ ...on, isStarted: false })).toBe(false);
    expect(shouldDetectOutline({ ...on, isBusy: true })).toBe(false);
  });
});
