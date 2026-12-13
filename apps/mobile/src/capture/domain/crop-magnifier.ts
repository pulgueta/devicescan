// The magnifier of the crop editor (F05): a round view with the picture at 2 times, centered on the
// handle that the person drags. Each function has the "worklet" directive, as in `crop-quad.ts`: the
// pan gesture moves the magnifier on the UI thread. The units are points of the picture area.

import type { Point, Size } from "./crop-quad";

/** The diameter of the magnifier in points. */
export const MAGNIFIER_DIAMETER = 120;

/** The part of the picture area below the magnifier where a finger can hide it, in points. */
export const FINGER_REACH = 48;

/**
 * Gives the top corner of the picture area for the magnifier: "left" by default. A finger in the
 * left half of the area (not at the middle), at `diameter + FINGER_REACH` from the top or less, can
 * hide the magnifier: then "right".
 */
export function magnifierSide(finger: Point, area: Size, diameter: number): "left" | "right" {
  "worklet";
  return finger.x < area.width / 2 && finger.y <= diameter + FINGER_REACH ? "right" : "left";
}

/**
 * Gives the move for a view of `area` size in the magnifier, scaled 2 times about its center (the
 * default origin of a transform), that puts `point` of the area at the center of the magnifier.
 */
export function magnifierShift(point: Point, area: Size, diameter: number): Point {
  "worklet";
  return {
    x: diameter / 2 + area.width / 2 - 2 * point.x,
    y: diameter / 2 + area.height / 2 - 2 * point.y,
  };
}
