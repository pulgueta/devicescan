import type { SettingStore } from "@/shared/application/settings";

// The capture mode of the scan screen (owner decision Q19). The setting is kept between sessions.

/**
 * `batch`: the camera stays open after each page, and "Done" opens the review screen. `single`: the
 * review screen opens after one page.
 */
export type CaptureMode = "batch" | "single";

/** The key in the table `settings`. The value is "batch" or "single". */
export const CAPTURE_MODE_KEY = "capture.mode";

/** The value for a new installation: batch mode (owner decision Q19). */
export const CAPTURE_MODE_AT_START: CaptureMode = "batch";

/**
 * Gives the kept setting. With no value, an unknown value, or a store that fails (for example when
 * the library did not open), it gives `CAPTURE_MODE_AT_START`.
 */
export async function readCaptureMode(store: Pick<SettingStore, "read">): Promise<CaptureMode> {
  try {
    const value = await store.read(CAPTURE_MODE_KEY);
    if (value === "batch" || value === "single") return value;
  } catch {
    // The scan screen still works: the capture shows its own failure.
  }
  return CAPTURE_MODE_AT_START;
}

export function writeCaptureMode(store: SettingStore, mode: CaptureMode): Promise<void> {
  return store.write(CAPTURE_MODE_KEY, mode);
}
