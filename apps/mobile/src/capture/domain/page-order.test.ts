import { describe, expect, test } from "bun:test";

import { moveItem } from "./page-order";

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
