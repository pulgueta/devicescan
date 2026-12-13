import { View } from "react-native";
import type { AccessibilityActionEvent } from "react-native";

import {
  CORNER_MOVES,
  HANDLE_ORDER,
  HANDLE_STEPS,
  handleHint,
  handleLabel,
  handlePoint,
  handleValueText,
} from "../application/crop-page";
import type { CropCorners, HandleStep, Rect, Segment } from "../application/crop-page";

// The touch target of a handle for the screen reader: 48 points (`size-12`), centered on it.
const HALF_TARGET = 24;

// iOS gives the swipe up and down of an adjustable control with no declared action, and shows each
// declared action in the actions list. Android needs the two actions for the swipes.
const SWIPES =
  process.env.EXPO_OS === "android" ? [{ name: "increment" }, { name: "decrement" }] : [];

/**
 * The 8 handles of the crop as adjustable controls of the screen reader (Q21), in the reading order
 * clockwise from the top-left corner. Each control is at its handle and has no picture: the overlay
 * draws the handles. `quad` is a copy of the crop that changes at the end of a drag and after each
 * step, not on each frame. Each control is in its own view that fills the picture area, in the
 * reading order: iOS orders the views by their place, thus views with the same place keep the order
 * of the list.
 */
export function CropHandleControls({
  quad,
  rect,
  segments,
  isDisabled,
  onStep,
}: {
  quad: CropCorners;
  rect: Rect;
  /** The lines that the app found, in points of the shown photo. */
  segments: readonly Segment[];
  isDisabled: boolean;
  onStep: (handle: number, step: HandleStep) => void;
}) {
  const size = { width: rect.width, height: rect.height };
  return HANDLE_ORDER.map((handle) => {
    const point = handlePoint(quad, handle);
    const onAction = (event: AccessibilityActionEvent) => {
      const step = HANDLE_STEPS.find((name) => name === event.nativeEvent.actionName);
      if (step && !isDisabled) onStep(handle, step);
    };
    return (
      <View key={handle} collapsable={false} pointerEvents="box-none" className="absolute inset-0">
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={handleLabel(handle)}
          accessibilityValue={{ text: handleValueText(quad, handle, size, segments) }}
          accessibilityHint={handleHint(handle)}
          accessibilityState={{ disabled: isDisabled }}
          accessibilityActions={handle < 4 ? [...SWIPES, ...CORNER_MOVES] : SWIPES}
          onAccessibilityAction={onAction}
          className="absolute size-12"
          // oxlint-disable-next-line react/forbid-component-props -- The place comes from the crop.
          style={{ left: rect.x + point.x - HALF_TARGET, top: rect.y + point.y - HALF_TARGET }}
        />
      </View>
    );
  });
}
