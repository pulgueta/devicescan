// The live page outline (F01) for the UI: the plain functions and the types that the outline view
// uses, and the rule that tells when the scan screen detects. The UI imports them from here, not
// from `domain`.

export { FULL_FRAME, outlineInView, polygonPoints, visibleArea } from "../domain/frame-outline";
export type { FrameOutline, FrameQuad, Size } from "../domain/frame-outline";
export { NO_SHOWN_OUTLINE, shownAfterResult } from "../domain/outline-hold";
export type { ShownOutline } from "../domain/outline-hold";

/**
 * The scan screen detects the page only while the camera state is `ready`, the screen is on the
 * screen and the app is in the foreground (`isActive`), the camera has started, and no photo is in
 * work. After a failed photo, `isBusy` is false again and the detection starts again.
 */
export function shouldDetectOutline({
  isReady,
  isActive,
  isStarted,
  isBusy,
}: {
  isReady: boolean;
  isActive: boolean;
  isStarted: boolean;
  isBusy: boolean;
}): boolean {
  return isReady && isActive && isStarted && !isBusy;
}
