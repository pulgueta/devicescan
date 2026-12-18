import { describe, expect, test } from "bun:test";

import { dropIndex, moveItem, slotAfterMove, tilePosition } from "./page-order";

describe("moveItem", () => {
  const pages = ["p1", "p2", "p3", "p4"];

  test("moves an item one place to the left or to the right", () => {
    expect(moveItem(pages, 2, 1)).toEqual(["p1", "p3", "p2", "p4"]);
    expect(moveItem(pages, 1, 2)).toEqual(["p1", "p3", "p2", "p4"]);
  });

  test("moves the first item to the right and the last item to the left", () => {
    expect(moveItem(pages, 0, 1)).toEqual(["p2", "p1", "p3", "p4"]);
    expect(moveItem(pages, 3, 2)).toEqual(["p1", "p2", "p4", "p3"]);
  });

  test("moves an item over more than one place", () => {
    expect(moveItem(pages, 0, 3)).toEqual(["p2", "p3", "p4", "p1"]);
    expect(moveItem(pages, 3, 0)).toEqual(["p4", "p1", "p2", "p3"]);
  });

  test("gives nothing when a place is outside the list, at the ends", () => {
    expect(moveItem(pages, 0, -1)).toBeNull();
    expect(moveItem(pages, 3, 4)).toBeNull();
    expect(moveItem(pages, 4, 3)).toBeNull();
    expect(moveItem([], 0, 0)).toBeNull();
  });

  test("does not change the list that it gets", () => {
    moveItem(pages, 0, 1);
    expect(pages).toEqual(["p1", "p2", "p3", "p4"]);
  });
});

describe("dropIndex", () => {
  // A thumbnail of the strip is 56 points wide, with a gap of 8 points.
  const step = 64;

  test("does not move the page for a distance less than half of a step", () => {
    expect(dropIndex(1, 0, step, 4)).toBe(1);
    expect(dropIndex(1, 31, step, 4)).toBe(1);
    expect(dropIndex(1, -31, step, 4)).toBe(1);
  });

  test("moves the page one place after half of a step", () => {
    expect(dropIndex(1, 33, step, 4)).toBe(2);
    expect(dropIndex(1, -33, step, 4)).toBe(0);
    expect(dropIndex(1, step, step, 4)).toBe(2);
  });

  test("moves the page over many places", () => {
    expect(dropIndex(0, 2 * step + 10, step, 4)).toBe(2);
    expect(dropIndex(3, -3 * step, step, 4)).toBe(0);
    expect(dropIndex(0, 3 * step - 20, step, 4)).toBe(3);
  });

  test("stops at the first and at the last place", () => {
    expect(dropIndex(2, 1000, step, 4)).toBe(3);
    expect(dropIndex(1, -1000, step, 4)).toBe(0);
    expect(dropIndex(3, step, step, 4)).toBe(3);
    expect(dropIndex(0, -step, step, 4)).toBe(0);
  });

  test("does not move the page of a strip with one page", () => {
    expect(dropIndex(0, 500, step, 1)).toBe(0);
    expect(dropIndex(0, -500, step, 1)).toBe(0);
  });
});

describe("slotAfterMove", () => {
  test("gives the place of each item after a move, as moveItem", () => {
    const items = ["p1", "p2", "p3", "p4"];
    for (let from = 0; from < items.length; from++) {
      for (let to = 0; to < items.length; to++) {
        const moved = moveItem(items, from, to) ?? [];
        const slots = items.map((_, slot) => slotAfterMove(slot, from, to));
        expect(items.map((item) => moved.indexOf(item))).toEqual(slots);
      }
    }
  });
});

describe("tilePosition", () => {
  test("puts each tile at its layout position with no shift at rest", () => {
    expect(tilePosition(0, 64, 0)).toEqual({ left: 0, translateX: 0 });
    expect(tilePosition(1, 64, 64)).toEqual({ left: 64, translateX: 0 });
    expect(tilePosition(8, 64, 512)).toEqual({ left: 512, translateX: 0 });
  });

  test("keeps the tile at the same screen position when the list changes during a drop", () => {
    // The tile is 10 points past its new place when the list changes.
    expect(tilePosition(0, 64, 138)).toEqual({ left: 0, translateX: 138 });
    expect(tilePosition(2, 64, 138)).toEqual({ left: 128, translateX: 10 });
    expect(tilePosition(2, 64, 0)).toEqual({ left: 128, translateX: -128 });
  });
});
