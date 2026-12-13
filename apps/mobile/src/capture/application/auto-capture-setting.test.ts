import { describe, expect, test } from "bun:test";

import type { SettingStore } from "@/shared/application/settings";

import {
  AUTO_CAPTURE_AT_START,
  AUTO_CAPTURE_KEY,
  readAutoCapture,
  writeAutoCapture,
} from "./auto-capture-setting";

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

describe("the auto-capture setting", () => {
  test("is on for a new installation", async () => {
    expect(AUTO_CAPTURE_AT_START).toBe(true);
    expect(await readAutoCapture(memoryStore())).toBe(AUTO_CAPTURE_AT_START);
  });

  test("is kept between sessions", async () => {
    const store = memoryStore();
    await writeAutoCapture(store, false);
    expect(store.values[AUTO_CAPTURE_KEY]).toBe("off");
    expect(await readAutoCapture(memoryStore(store.values))).toBe(false);
    await writeAutoCapture(store, true);
    expect(store.values[AUTO_CAPTURE_KEY]).toBe("on");
    expect(await readAutoCapture(store)).toBe(true);
  });

  test("an unknown stored value gives the value for a new installation", async () => {
    expect(await readAutoCapture(memoryStore({ [AUTO_CAPTURE_KEY]: "maybe" }))).toBe(
      AUTO_CAPTURE_AT_START,
    );
  });

  test("a store that fails gives the value for a new installation", async () => {
    const failing: SettingStore = {
      read: async () => {
        throw new Error("The library did not open.");
      },
      write: async () => {},
    };
    expect(await readAutoCapture(failing)).toBe(AUTO_CAPTURE_AT_START);
  });
});
