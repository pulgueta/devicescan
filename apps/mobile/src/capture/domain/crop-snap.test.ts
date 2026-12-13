import { describe, expect, test } from "bun:test";

import { moveEdge, type Quad } from "./crop-quad";
import { CORNER_SNAP, EDGE_SNAP, snapCorner, snapEdge, type Segment } from "./crop-snap";

const horizontal: Segment = { start: { x: 0, y: 100 }, end: { x: 200, y: 100 } };
const vertical: Segment = { start: { x: 100, y: 0 }, end: { x: 100, y: 200 } };

describe("snapCorner", () => {
  test("has the default limits of the design", () => {
    expect(CORNER_SNAP).toEqual({ crossing: 16, line: 10 });
  });

  test("goes to a crossing of two segments near the point", () => {
    expect(snapCorner({ x: 108, y: 106 }, [horizontal, vertical], CORNER_SNAP)).toEqual({
      kind: "crossing",
      point: { x: 100, y: 100 },
    });
  });

  test("prefers a crossing to a line that is nearer", () => {
    // 12 from the crossing, 1 from the horizontal segment.
    expect(snapCorner({ x: 112, y: 101 }, [horizontal, vertical], CORNER_SNAP)).toEqual({
      kind: "crossing",
      point: { x: 100, y: 100 },
    });
  });

  test("goes onto the nearest segment when no crossing is near", () => {
    expect(snapCorner({ x: 150, y: 106 }, [horizontal, vertical], CORNER_SNAP)).toEqual({
      kind: "line",
      point: { x: 150, y: 100 },
    });
    expect(snapCorner({ x: 96, y: 160 }, [horizontal, vertical], CORNER_SNAP)).toEqual({
      kind: "line",
      point: { x: 100, y: 160 },
    });
  });

  test("does not snap a point that is farther than the line limit from a segment", () => {
    // 13 from the segment: more than the line limit (10), less than the crossing limit (16).
    expect(snapCorner({ x: 150, y: 113 }, [horizontal], CORNER_SNAP)).toEqual({
      kind: "none",
      point: { x: 150, y: 113 },
    });
  });

  test("goes onto the nearest of two segments, not the last one", () => {
    const lower: Segment = { start: { x: 0, y: 110 }, end: { x: 200, y: 110 } };
    expect(snapCorner({ x: 150, y: 103 }, [horizontal, lower], CORNER_SNAP)).toEqual({
      kind: "line",
      point: { x: 150, y: 100 },
    });
  });

  test("snaps at a distance equal to a limit, but not past it", () => {
    // 16 from the crossing (100, 100).
    expect(snapCorner({ x: 116, y: 100 }, [horizontal, vertical], CORNER_SNAP).kind).toBe(
      "crossing",
    );
    expect(snapCorner({ x: 116.5, y: 100 }, [horizontal, vertical], CORNER_SNAP).kind).toBe("line");
    // 10 from the horizontal segment.
    expect(snapCorner({ x: 150, y: 110 }, [horizontal], CORNER_SNAP).kind).toBe("line");
    expect(snapCorner({ x: 150, y: 110.5 }, [horizontal], CORNER_SNAP).kind).toBe("none");
  });

  test("goes to the end of a segment when the point is past it", () => {
    expect(snapCorner({ x: 205, y: 103 }, [horizontal], CORNER_SNAP)).toEqual({
      kind: "line",
      point: { x: 200, y: 100 },
    });
  });

  test("does not snap a point that is far from all segments", () => {
    expect(snapCorner({ x: 50, y: 50 }, [horizontal, vertical], CORNER_SNAP)).toEqual({
      kind: "none",
      point: { x: 50, y: 50 },
    });
    expect(snapCorner({ x: 50, y: 50 }, [], CORNER_SNAP)).toEqual({
      kind: "none",
      point: { x: 50, y: 50 },
    });
  });

  test("gives no crossing for segments that are almost parallel", () => {
    // 5.7 degrees apart, and the two lines cross at (100, 100) on the two segments.
    const other: Segment = { start: { x: 0, y: 110 }, end: { x: 200, y: 90 } };
    const snap = snapCorner({ x: 101, y: 103 }, [horizontal, other], CORNER_SNAP);
    expect(snap.kind).toBe("line");
  });

  test("accepts a crossing a little past the end of a segment, but not far past it", () => {
    // The crossing (100, 100) is 3 past the start of a segment of 197: less than 3 %.
    const near: Segment = { start: { x: 100, y: 103 }, end: { x: 100, y: 300 } };
    expect(snapCorner({ x: 100, y: 104 }, [horizontal, near], CORNER_SNAP)).toEqual({
      kind: "crossing",
      point: { x: 100, y: 100 },
    });
    // 10 past the start of a segment of 190: more than 3 %.
    const far: Segment = { start: { x: 100, y: 110 }, end: { x: 100, y: 300 } };
    expect(snapCorner({ x: 100, y: 104 }, [horizontal, far], CORNER_SNAP).kind).toBe("line");
  });

  test("ignores a segment with no length", () => {
    const dot: Segment = { start: { x: 52, y: 50 }, end: { x: 52, y: 50 } };
    expect(snapCorner({ x: 50, y: 50 }, [dot, horizontal], CORNER_SNAP)).toEqual({
      kind: "none",
      point: { x: 50, y: 50 },
    });
  });

  test("uses the limits that the caller gives", () => {
    expect(
      snapCorner({ x: 108, y: 106 }, [horizontal, vertical], { crossing: 5, line: 3 }),
    ).toEqual({
      kind: "none",
      point: { x: 108, y: 106 },
    });
  });
});

const box: Quad = {
  topLeft: { x: 100, y: 100 },
  topRight: { x: 300, y: 100 },
  bottomRight: { x: 300, y: 200 },
  bottomLeft: { x: 100, y: 200 },
};
const across = (y: number): Segment => ({ start: { x: 90, y }, end: { x: 310, y } });

describe("snapEdge", () => {
  test("has the default limits of the design", () => {
    expect(EDGE_SNAP).toEqual({ line: 12, angle: 6 });
  });

  test("gives the distance that puts the edge on a near segment", () => {
    expect(snapEdge(box, 0, [across(92)], EDGE_SNAP)).toBeCloseTo(8);
    expect(snapEdge(box, 0, [across(108)], EDGE_SNAP)).toBeCloseTo(-8);
    const right: Segment = { start: { x: 306, y: 80 }, end: { x: 306, y: 230 } };
    expect(snapEdge(box, 1, [right], EDGE_SNAP)).toBeCloseTo(6);
  });

  test("gives a distance that moveEdge uses to put the edge on the segment", () => {
    const distance = snapEdge(box, 0, [across(92)], EDGE_SNAP);
    if (distance === null) throw new Error("No snap.");
    const moved = moveEdge(box, 0, distance, { width: 400, height: 300 }, 6);
    expect(moved.topLeft.y).toBeCloseTo(92);
    expect(moved.topRight.y).toBeCloseTo(92);
  });

  test("takes the nearest of two segments", () => {
    expect(snapEdge(box, 0, [across(92), across(105)], EDGE_SNAP)).toBeCloseTo(-5);
  });

  test("puts the middle of the edge on a segment that is a little turned", () => {
    // 3 degrees: at x = 200 the segment is at y = 92.
    const slope = Math.tan((3 * Math.PI) / 180);
    const turned: Segment = {
      start: { x: 90, y: 92 - 110 * slope },
      end: { x: 310, y: 92 + 110 * slope },
    };
    expect(snapEdge(box, 0, [turned], EDGE_SNAP)).toBeCloseTo(8);
  });

  test("does not snap to a segment with a larger angle", () => {
    const slope = Math.tan((8 * Math.PI) / 180);
    const turned: Segment = {
      start: { x: 90, y: 96 - 110 * slope },
      end: { x: 310, y: 96 + 110 * slope },
    };
    expect(snapEdge(box, 0, [turned], EDGE_SNAP)).toBeNull();
  });

  test("does not snap to a segment that is far from the middle of the edge", () => {
    expect(snapEdge(box, 0, [across(80)], EDGE_SNAP)).toBeNull();
    // On the line of the edge, but far from its middle.
    const beside: Segment = { start: { x: 320, y: 100 }, end: { x: 400, y: 100 } };
    expect(snapEdge(box, 0, [beside], EDGE_SNAP)).toBeNull();
    expect(snapEdge(box, 0, [], EDGE_SNAP)).toBeNull();
  });
});
