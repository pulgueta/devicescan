import { View } from "react-native";
import { createAnimatedComponent, useAnimatedProps } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import Svg, { Circle, G, Polygon } from "react-native-svg";
import { useCSSVariable } from "uniwind";

import { handlePoint, polygonPoints } from "../application/crop-page";
import type { CropCorners, Rect } from "../application/crop-page";

const AnimatedPolygon = createAnimatedComponent(Polygon);
const AnimatedCircle = createAnimatedComponent(Circle);

// DESIGN.md, Scan: a 3 px edge outline in the marker colour.
const EDGE_WIDTH = 3;
const CORNER_RADIUS = 11;
const EDGE_RADIUS = 8;
// A snapped handle is larger and has a thick dark border on the marker colour: not colour alone.
const SNAP_GROWTH = 3;
const BORDER_WIDTH = 2;
const SNAP_BORDER_WIDTH = 4;
// Handle 0 to 3 is a corner, 4 to 7 the middle of an edge (`crop-handles.ts`).
const HANDLES = [0, 1, 2, 3, 4, 5, 6, 7];

type Colors = { marker: string; onMarker: string; onCamera: string; camera: string };

/** One handle. It follows the quad on the UI thread. */
function Handle({
  handle,
  quad,
  active,
  snapped,
  colors,
}: {
  handle: number;
  quad: SharedValue<CropCorners>;
  active: SharedValue<number>;
  snapped: SharedValue<boolean>;
  colors: Colors;
}) {
  const radius = handle < 4 ? CORNER_RADIUS : EDGE_RADIUS;
  const animatedProps = useAnimatedProps(() => {
    const point = handlePoint(quad.get(), handle);
    const isSnapped = snapped.get() && active.get() === handle;
    return {
      cx: point.x,
      cy: point.y,
      r: isSnapped ? radius + SNAP_GROWTH : radius,
      fill: isSnapped ? colors.marker : colors.onCamera,
      stroke: isSnapped ? colors.onMarker : colors.camera,
      strokeWidth: isSnapped ? SNAP_BORDER_WIDTH : BORDER_WIDTH,
    };
  });
  return <AnimatedCircle animatedProps={animatedProps} />;
}

/**
 * The crop over the photo: the quad as a polygon, 4 corner handles and 4 edge handles. `quad` is in
 * points relative to the shown photo, and `rect` is the place of the shown photo in this view. The
 * handle that the person drags (`active`) looks different while it is on a detected edge
 * (`snapped`). It takes no touches (the pan gesture of the editor is on its parent) and the screen
 * reader does not read it. No animation: the UI thread draws each gesture update.
 */
export function CropOverlay({
  quad,
  active,
  snapped,
  rect,
}: {
  quad: SharedValue<CropCorners>;
  active: SharedValue<number>;
  snapped: SharedValue<boolean>;
  rect: Rect;
}) {
  const colors: Colors = {
    marker: String(useCSSVariable("--color-marker")),
    onMarker: String(useCSSVariable("--color-on-marker")),
    onCamera: String(useCSSVariable("--color-on-camera")),
    camera: String(useCSSVariable("--color-camera")),
  };
  const edgeProps = useAnimatedProps(() => ({ points: polygonPoints(quad.get()) }));

  return (
    <View
      className="absolute inset-0"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width="100%" height="100%">
        <G transform={`translate(${rect.x} ${rect.y})`}>
          <AnimatedPolygon
            fill="none"
            stroke={colors.marker}
            strokeWidth={EDGE_WIDTH}
            strokeLinejoin="round"
            animatedProps={edgeProps}
          />
          {HANDLES.map((handle) => (
            <Handle
              key={handle}
              handle={handle}
              quad={quad}
              active={active}
              snapped={snapped}
              colors={colors}
            />
          ))}
        </G>
      </Svg>
    </View>
  );
}
