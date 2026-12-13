import type { SettingStore } from "@/shared/application/settings";

// The auto-capture switch of the scan screen (F01). The setting is kept between sessions.

/** The key in the table `settings`. The value is "on" or "off". */
export const AUTO_CAPTURE_KEY = "capture.autoCapture";

/** The value for a new installation: auto-capture is on (owner decision Q18). */
export const AUTO_CAPTURE_AT_START = true;

/**
 * Gives the kept setting. With no value, an unknown value, or a store that fails (for example when
 * the library did not open), it gives `AUTO_CAPTURE_AT_START`.
 */
export async function readAutoCapture(store: Pick<SettingStore, "read">): Promise<boolean> {
  try {
    const value = await store.read(AUTO_CAPTURE_KEY);
    if (value === "on") return true;
    if (value === "off") return false;
  } catch {
    // The scan screen still works: the capture shows its own failure.
  }
  return AUTO_CAPTURE_AT_START;
}

export function writeAutoCapture(store: SettingStore, isOn: boolean): Promise<void> {
  return store.write(AUTO_CAPTURE_KEY, isOn ? "on" : "off");
}
