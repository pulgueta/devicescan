import { describe, expect, test } from "bun:test";

import { FINGER_REACH, MAGNIFIER_DIAMETER, magnifierShift, magnifierSide } from "./crop-magnifier";

const area = { width: 400, height: 600 };
const diameter = 120;

describe("magnifierSide", () => {
  test("uses a diameter of 120 points and a finger reach of 48 points", () => {
    expect(MAGNIFIER_DIAMETER).toBe(120);
    expect(FINGER_REACH).toBe(48);
  });

  test("is at the top left for a finger at the right", () => {
    expect(magnifierSide({ x: 300, y: 50 }, area, diameter)).toBe("left");
  });

  test("goes to the top right for a finger at the left near the top", () => {
    expect(magnifierSide({ x: 50, y: 50 }, area, diameter)).toBe("right");
  });

  test("stays at the top left for a finger at the left below the magnifier", () => {
    expect(magnifierSide({ x: 50, y: 300 }, area, diameter)).toBe("left");
  });

  test("at the limits: the middle of the area is not the left half, the reach is inclusive", () => {
    expect(magnifierSide({ x: 200, y: 50 }, area, diameter)).toBe("left");
    expect(magnifierSide({ x: 199.9, y: 50 }, area, diameter)).toBe("right");
    expect(magnifierSide({ x: 50, y: 168 }, area, diameter)).toBe("right");
    expect(magnifierSide({ x: 50, y: 168.1 }, area, diameter)).toBe("left");
  });
});

describe("magnifierShift", () => {
  test("puts the point at the center of the magnifier at 2 times", () => {
    const point = { x: 100, y: 150 };
    const shift = magnifierShift(point, area, diameter);
    // A view of `area` size, scaled 2 times about its center, then moved by `shift`.
    const center = { x: area.width / 2, y: area.height / 2 };
    const shown = {
      x: center.x + shift.x + 2 * (point.x - center.x),
      y: center.y + shift.y + 2 * (point.y - center.y),
    };
    expect(shown).toEqual({ x: 60, y: 60 });
  });
});
