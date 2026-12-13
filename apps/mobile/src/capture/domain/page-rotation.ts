/** A clockwise turn of a page in degrees. */
export type Rotation = 0 | 90 | 180 | 270;

/** The four corners of a page, in the order of the perspective step. */
export type Corners<Point> = {
  topLeft: Point;
  topRight: Point;
  bottomRight: Point;
  bottomLeft: Point;
};

const NEXT_ROTATION: Record<Rotation, Rotation> = { 0: 90, 90: 180, 180: 270, 270: 0 };

/** Gives the turn after one more quarter turn clockwise. Four quarter turns give no turn. */
export function nextRotation(rotation: Rotation): Rotation {
  return NEXT_ROTATION[rotation];
}

/**
 * Gives the corners that make the page turned clockwise by `rotation`. The perspective step puts
 * `topLeft` at the origin of the page and goes clockwise (`packages/image-pipeline/cpp/core/
 * perspective.cpp`). After a quarter turn clockwise, the corner that was at the bottom left is at
 * the top left. Thus each quarter turn shifts the corners one place in the cycle. The order stays
 * clockwise, thus the perspective step accepts the corners.
 */
export function rotatedQuad<Point>(quad: Corners<Point>, rotation: Rotation): Corners<Point> {
  // The crop editor also runs this on the UI thread (Reanimated); elsewhere the directive does nothing.
  "worklet";
  let turned = quad;
  for (let turn = 0; turn < rotation; turn += 90) {
    turned = {
      topLeft: turned.bottomLeft,
      topRight: turned.topLeft,
      bottomRight: turned.topRight,
      bottomLeft: turned.bottomRight,
    };
  }
  return turned;
}

/** Gives the turn that undoes `rotation`: `rotatedQuad` with it gives back the first corners. */
export function inverseRotation(rotation: Rotation): Rotation {
  "worklet";
  return rotation === 0 ? 0 : rotation === 90 ? 270 : rotation === 180 ? 180 : 90;
}
