import { View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import {
  createAnimatedComponent,
  useAnimatedProps,
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import Svg, { Circle, Polygon } from "react-native-svg";
import { useCSSVariable } from "uniwind";

import {
  NO_SHOWN_OUTLINE,
  outlineInView,
  polygonPoints,
  shownAfterResult,
} from "../application/live-outline";
import type { FrameOutline, FrameQuad, ShownOutline, Size } from "../application/live-outline";

const AnimatedPolygon = createAnimatedComponent(Polygon);
const AnimatedCircle = createAnimatedComponent(Circle);

// DESIGN.md, Scan: a 3 px edge outline and 4 round corner handles in the marker colour.
const EDGE_WIDTH = 3;
// While auto-capture waits for the stable time ("Hold still"), the edge is thicker: the photo comes
// soon.
const HOLD_EDGE_WIDTH = 6;
const HANDLE_RADIUS = 6;
const NO_POINTS = "0,0 0,0 0,0 0,0";

/** One round corner handle. It is not visible while there is no outline. */
function Handle({
  corners,
  corner,
  color,
}: {
  corners: SharedValue<FrameQuad | null>;
  corner: keyof FrameQuad;
  color: string;
}) {
  const animatedProps = useAnimatedProps(() => {
    const quad = corners.get();
    return quad
      ? { cx: quad[corner].x, cy: quad[corner].y, opacity: 1 }
      : { cx: 0, cy: 0, opacity: 0 };
  });
  return <AnimatedCircle r={HANDLE_RADIUS} fill={color} animatedProps={animatedProps} />;
}

/**
 * The detected page over the camera preview. Put it over `DocumentCameraView`: it fills its parent
 * as the preview does (resize mode "cover"). With no outline, and while the detection is off
 * (`isDetecting`), it draws nothing. It takes no touches and the screen reader does not read it. The
 * UI thread updates it for each detector result, with the hold rule (`shownAfterResult`) and no
 * animation (thus no change for reduced motion). While `isHolding` is true, the edge is thicker.
 */
export function PageOutline({
  outline,
  isDetecting,
  isHolding,
}: {
  outline: SharedValue<FrameOutline | null>;
  isDetecting: SharedValue<boolean>;
  isHolding?: SharedValue<boolean>;
}) {
  const color = String(useCSSVariable("--color-marker"));
  const view = useSharedValue<Size>({ width: 0, height: 0 });
  const shown = useSharedValue<ShownOutline>(NO_SHOWN_OUTLINE);

  useAnimatedReaction(
    () => ({ result: outline.get(), isOn: isDetecting.get() }),
    ({ result, isOn }) => {
      shown.set(shownAfterResult(shown.get(), result, isOn));
    },
  );

  const corners = useDerivedValue(() => {
    const { corners: frameCorners, frameWidth, frameHeight } = shown.get();
    const viewSize = view.get();
    if (!isDetecting.get() || frameCorners === null) return null;
    if (viewSize.width === 0 || viewSize.height === 0) return null;
    return outlineInView(frameCorners, { width: frameWidth, height: frameHeight }, viewSize);
  });

  const edgeProps = useAnimatedProps(() => {
    const quad = corners.get();
    const strokeWidth = isHolding?.get() ? HOLD_EDGE_WIDTH : EDGE_WIDTH;
    return quad
      ? { points: polygonPoints(quad), opacity: 1, strokeWidth }
      : { points: NO_POINTS, opacity: 0, strokeWidth };
  });

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    view.set({ width, height });
  };

  return (
    <View
      className="absolute inset-0"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={onLayout}
    >
      <Svg width="100%" height="100%">
        <AnimatedPolygon
          fill="none"
          stroke={color}
          strokeWidth={EDGE_WIDTH}
          strokeLinejoin="round"
          animatedProps={edgeProps}
        />
        <Handle corners={corners} corner="topLeft" color={color} />
        <Handle corners={corners} corner="topRight" color={color} />
        <Handle corners={corners} corner="bottomRight" color={color} />
        <Handle corners={corners} corner="bottomLeft" color={color} />
      </Svg>
    </View>
  );
}
