import type { ReactNode } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import {
  MAGNIFIER_DIAMETER,
  handlePoint,
  magnifierShift,
  magnifierSide,
} from "../application/crop-page";
import type { CropCorners, Point, Rect, Size } from "../application/crop-page";

// The space from the magnifier to the top and the side of the picture area: `top-2`. The class
// `size-30` is 120 points, `MAGNIFIER_DIAMETER`.
const INSET = 8;

/**
 * The magnifier of the crop (F05): while the person drags a handle, a round view in a top corner of
 * the picture area shows `children` (the same picture and crop lines as the editor) at 2 times,
 * centered on the handle (not the finger), with a center mark. It is on the side away from the
 * finger (`magnifierSide`). The UI thread moves it, with no animation. It takes no touches and the
 * screen reader does not read it. `box` is the size of the picture area, `rect` the place of the
 * shown photo in it, and `finger` the touch point in it.
 */
export function CropMagnifier({
  box,
  rect,
  quad,
  active,
  finger,
  children,
}: {
  box: Size;
  rect: Rect;
  quad: SharedValue<CropCorners>;
  active: SharedValue<number>;
  finger: SharedValue<Point>;
  children: ReactNode;
}) {
  const place = useAnimatedStyle(() => {
    const side = magnifierSide(finger.get(), box, MAGNIFIER_DIAMETER);
    return {
      opacity: active.get() < 0 ? 0 : 1,
      left: side === "left" ? INSET : box.width - INSET - MAGNIFIER_DIAMETER,
    };
  });
  const zoom = useAnimatedStyle(() => {
    const point = handlePoint(quad.get(), Math.max(active.get(), 0));
    const shift = magnifierShift(
      { x: rect.x + point.x, y: rect.y + point.y },
      box,
      MAGNIFIER_DIAMETER,
    );
    return { transform: [{ translateX: shift.x }, { translateY: shift.y }, { scale: 2 }] };
  });

  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute top-2 size-30 overflow-hidden rounded-full bg-camera"
      // oxlint-disable-next-line react/forbid-component-props -- The animated side and visibility.
      style={place}
    >
      <Animated.View
        className="absolute top-0 left-0"
        // oxlint-disable-next-line react/forbid-component-props -- The size of the picture area and the animated zoom.
        style={[{ width: box.width, height: box.height }, zoom]}
      >
        {children}
      </Animated.View>
      {/* The ring is over the picture: a border on the clip view would move the picture in. */}
      <View className="absolute inset-0 rounded-full border-2 border-on-camera" />
      <View className="absolute inset-0 items-center justify-center">
        <View className="size-2 rounded-full border border-camera bg-marker" />
      </View>
    </Animated.View>
  );
}
