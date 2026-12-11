import { createFrameDetector } from "image-pipeline";

import type { FrameOutlineDetector } from "../application/ports";
import { frameOutlineDetector } from "./frame-outline-detector";
import type { FrameLike } from "./frame-outline-detector";

let detector: FrameOutlineDetector<FrameLike> | undefined;

/**
 * The frame detector of the live outline on the native `FrameDetector` of `image-pipeline`. The
 * native object is made at the first call, not when the app starts.
 */
export function nitroFrameOutlineDetector(): FrameOutlineDetector<FrameLike> {
  detector ??= frameOutlineDetector({
    detector: createFrameDetector(),
    os: process.env.EXPO_OS === "ios" ? "ios" : "android",
  });
  return detector;
}
