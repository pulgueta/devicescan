import { describe, expect, test } from "bun:test";

import type { SettingStore } from "@/shared/application/settings";

import {
  CAPTURE_MODE_AT_START,
  CAPTURE_MODE_KEY,
  readCaptureMode,
  writeCaptureMode,
} from "./capture-mode-setting";

function memoryStore(values: Record<string, string> = {}): SettingStore & {
  values: Record<string, string>;
} {
  return {
    values,
    read: async (key) => values[key] ?? null,
    write: async (key, value) => {
      values[key] = value;
    },
  };
}

describe("the capture mode setting", () => {
  test("is batch mode for a new installation", async () => {
    expect(CAPTURE_MODE_AT_START).toBe("batch");
    expect(await readCaptureMode(memoryStore())).toBe("batch");
  });

  test("is kept between sessions with the key capture.mode", async () => {
    const store = memoryStore();
    await writeCaptureMode(store, "single");
    expect(CAPTURE_MODE_KEY).toBe("capture.mode");
    expect(store.values[CAPTURE_MODE_KEY]).toBe("single");
    expect(await readCaptureMode(memoryStore(store.values))).toBe("single");
    await writeCaptureMode(store, "batch");
    expect(store.values[CAPTURE_MODE_KEY]).toBe("batch");
    expect(await readCaptureMode(store)).toBe("batch");
  });

  test("an unknown stored value gives the value for a new installation", async () => {
    expect(await readCaptureMode(memoryStore({ [CAPTURE_MODE_KEY]: "burst" }))).toBe("batch");
  });

  test("a store that fails gives the value for a new installation", async () => {
    const store = {
      read: async () => {
        throw new Error("The library did not open.");
      },
    };
    expect(await readCaptureMode(store)).toBe("batch");
  });
});
