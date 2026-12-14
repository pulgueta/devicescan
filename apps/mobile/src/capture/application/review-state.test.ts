import { describe, expect, test } from "bun:test";

import type { BatchPage } from "./batch";
import {
  REVIEW_AT_START,
  dropPage,
  hidePage,
  opensCropAtOnce,
  pageLabelOf,
  reviewView,
  tileLabel,
  undoHide,
} from "./review-state";

const page = (id: string, hasOriginal = true, noOutlineFound = false): BatchPage => ({
  id,
  imageFile: `page-${id}`,
  thumbnailFile: `page-${id}.thumbnail`,
  filter: "auto",
  filterIntensity: 1,
  hasOriginal,
  noOutlineFound,
});
const pages = [page("p1"), page("p2"), page("p3")];
const ids = (list: readonly BatchPage[]) => list.map((item) => item.id);

describe("quality warnings", () => {
  for (const [quality, issue, action] of [
    ["blur", "The page is not sharp.", "Hold the phone still and try again."],
    ["glare", "Light reflects on the page.", "Move the phone or the light, then try again."],
    [
      "both",
      "The page is not sharp and light reflects on it.",
      "Hold the phone still, move away from the light, and try again.",
    ],
  ] as const) {
    test(`shows ${quality} only for the selected page and permits Save`, () => {
      const marked = { ...page("p2"), quality };
      const batch = [page("p1"), marked];
      const view = reviewView(batch, { selectedId: "p2", hiddenId: null });
      expect(view.qualityWarning).toBe(`${issue} ${action}`);
      expect(view.canSave).toBe(true);
      expect(tileLabel(marked, 1, 2)).toBe(`Page 2 of 2. ${issue}`);
      expect(reviewView(batch, REVIEW_AT_START).qualityWarning).toBeUndefined();
    });
  }

  test("shows only the missing edges until the person sets the crop", () => {
    const marked = { ...page("p1", true, true), quality: "both" } as const;
    const view = reviewView([marked], REVIEW_AT_START);
    expect(view.needsCrop).toBe(true);
    expect(view.canSave).toBe(true);
    expect(view.qualityWarning).toBeUndefined();
    expect(tileLabel(marked, 0, 1)).toBe("Page 1 of 1. The app did not find the page edges.");
    expect(
      reviewView([{ ...marked, noOutlineFound: false }], REVIEW_AT_START).qualityWarning,
    ).toBeDefined();
  });

  test("does not mark a page after Keep page", () => {
    const kept = { ...page("p1"), quality: "kept" } as const;
    expect(reviewView([kept], REVIEW_AT_START).qualityWarning).toBeUndefined();
    expect(tileLabel(kept, 0, 1)).toBe("Page 1 of 1");
  });
});

describe("reviewView", () => {
  test("shows the first page when no page is selected", () => {
    const view = reviewView(pages, REVIEW_AT_START);

    expect(view.page?.id).toBe("p1");
    expect(view.label).toBe("Page 1 of 3");
    expect(ids(view.visible)).toEqual(["p1", "p2", "p3"]);
  });

  test("shows the selected page with its place", () => {
    const view = reviewView(pages, { selectedId: "p2", hiddenId: null });

    expect(view.page?.id).toBe("p2");
    expect(view.index).toBe(1);
    expect(view.label).toBe("Page 2 of 3");
  });

  test("shows the first page when the selected page is not in the batch", () => {
    expect(reviewView(pages, { selectedId: "gone", hiddenId: null }).page?.id).toBe("p1");
  });

  test("permits a move only away from the ends", () => {
    const first = reviewView(pages, { selectedId: "p1", hiddenId: null });
    const middle = reviewView(pages, { selectedId: "p2", hiddenId: null });
    const last = reviewView(pages, { selectedId: "p3", hiddenId: null });

    expect([first.canMoveLeft, first.canMoveRight]).toEqual([false, true]);
    expect([middle.canMoveLeft, middle.canMoveRight]).toEqual([true, true]);
    expect([last.canMoveLeft, last.canMoveRight]).toEqual([true, false]);
    expect(reviewView([page("p1")], REVIEW_AT_START)).toMatchObject({
      canMoveLeft: false,
      canMoveRight: false,
    });
  });

  test("permits a rotation only for a page with its original photo", () => {
    expect(reviewView([page("p1")], REVIEW_AT_START).canRotate).toBe(true);
    expect(reviewView([page("p1", false)], REVIEW_AT_START).canRotate).toBe(false);
  });

  test("permits a crop only for a page with its original photo", () => {
    expect(reviewView([page("p1")], REVIEW_AT_START).canCrop).toBe(true);
    expect(reviewView([page("p1", false)], REVIEW_AT_START).canCrop).toBe(false);
  });

  test("asks for a crop only when the selected page has no outline that the detector found", () => {
    const marked = [page("p1"), page("p2", true, true)];

    expect(reviewView(marked, { selectedId: "p2", hiddenId: null }).needsCrop).toBe(true);
    expect(reviewView(marked, { selectedId: "p1", hiddenId: null }).needsCrop).toBe(false);
  });

  test("does not ask for a crop that is not possible: the page has no original photo", () => {
    const view = reviewView([page("p1", false, true)], REVIEW_AT_START);

    expect(view.canCrop).toBe(false);
    expect(view.needsCrop).toBe(false);
    // The thumbnail keeps its mark and its label.
    expect(tileLabel(page("p1", false, true), 0, 1)).toBe(
      "Page 1 of 1. The app did not find the page edges.",
    );
  });

  test("does not show the hidden page, and counts only the pages that show", () => {
    const view = reviewView(pages, { selectedId: "p3", hiddenId: "p2" });

    expect(ids(view.visible)).toEqual(["p1", "p3"]);
    expect(view.label).toBe("Page 2 of 2");
    expect(view.canSave).toBe(true);
  });

  test("has no page, and no Save, when the only page is hidden or the batch is empty", () => {
    const hidden = reviewView([page("p1")], { selectedId: undefined, hiddenId: "p1" });

    expect(hidden.page).toBeUndefined();
    expect(hidden.visible).toEqual([]);
    expect(hidden.canSave).toBe(false);
    expect(hidden.canMoveLeft || hidden.canMoveRight || hidden.canRotate || hidden.canCrop).toBe(
      false,
    );
    expect(hidden.needsCrop).toBe(false);
    expect(reviewView([], REVIEW_AT_START).canSave).toBe(false);
  });
});

describe("hidePage", () => {
  test("hides the page and selects the page that takes its place", () => {
    const state = hidePage(pages, { selectedId: "p2", hiddenId: null }, "p2");

    expect(state).toEqual({ selectedId: "p3", hiddenId: "p2" });
  });

  test("selects the page before it when the last page is hidden", () => {
    expect(hidePage(pages, { selectedId: "p3", hiddenId: null }, "p3")).toEqual({
      selectedId: "p2",
      hiddenId: "p3",
    });
  });

  test("selects no page when the only page is hidden", () => {
    expect(hidePage([page("p1")], REVIEW_AT_START, "p1")).toEqual({
      selectedId: undefined,
      hiddenId: "p1",
    });
  });

  test("hides the first page when no page is selected", () => {
    expect(hidePage(pages, REVIEW_AT_START, "p1")).toEqual({ selectedId: "p2", hiddenId: "p1" });
  });

  test("does not count a page that is already hidden as the next page", () => {
    // The delete of p2 is committed, but the batch is not read again yet.
    expect(hidePage(pages, { selectedId: "p1", hiddenId: "p2" }, "p1")).toEqual({
      selectedId: "p3",
      hiddenId: "p1",
    });
  });
});

describe("undoHide", () => {
  test("shows the hidden page again and selects it", () => {
    const hidden = hidePage(pages, { selectedId: "p2", hiddenId: null }, "p2");

    expect(undoHide(hidden)).toEqual({ selectedId: "p2", hiddenId: null });
    expect(ids(reviewView(pages, undoHide(hidden)).visible)).toEqual(["p1", "p2", "p3"]);
  });

  test("changes nothing when no page is hidden", () => {
    expect(undoHide({ selectedId: "p1", hiddenId: null })).toEqual({
      selectedId: "p1",
      hiddenId: null,
    });
  });
});

describe("pageLabelOf", () => {
  test("gives the place of the page in the pages of the last change", () => {
    // Delete p1 (it waits), then delete p2: the delete of p1 is committed before the delete of p2.
    // Undo of p2 then speaks its place in the batch without p1.
    const afterFirstDelete = [page("p2"), page("p3")];

    expect(pageLabelOf(afterFirstDelete, "p2")).toBe("Page 1 of 2");
    expect(pageLabelOf(pages, "p3")).toBe("Page 3 of 3");
  });

  test("gives nothing for a page that is not in the pages", () => {
    expect(pageLabelOf([page("p2"), page("p3")], "p1")).toBeUndefined();
  });
});

describe("dropPage", () => {
  const four = [page("p1"), page("p2"), page("p3"), page("p4")];

  test("puts the page at its new place, and the other pages keep their order", () => {
    expect(ids(dropPage(four, REVIEW_AT_START, "p1", 3))).toEqual(["p2", "p3", "p4", "p1"]);
    expect(ids(dropPage(four, REVIEW_AT_START, "p4", 0))).toEqual(["p4", "p1", "p2", "p3"]);
    expect(ids(dropPage(four, REVIEW_AT_START, "p2", 2))).toEqual(["p1", "p3", "p2", "p4"]);
  });

  test("does not count the hidden page: the place is among the pages that show", () => {
    const state = { selectedId: "p4", hiddenId: "p2" };

    const dropped = dropPage(four, state, "p4", 0);

    expect(ids(reviewView(dropped, state).visible)).toEqual(["p4", "p1", "p3"]);
    // The last place of the pages that show is 2, not 3.
    expect(ids(reviewView(dropPage(four, state, "p1", 2), state).visible)).toEqual([
      "p3",
      "p4",
      "p1",
    ]);
    // The hidden page stays in the list, for an undo.
    expect(ids(dropped)).toContain("p2");
  });

  test("keeps the selected page selected", () => {
    const state = { selectedId: "p3", hiddenId: null };

    expect(reviewView(dropPage(four, state, "p3", 0), state)).toMatchObject({
      index: 0,
      label: "Page 1 of 4",
      page: { id: "p3" },
    });
  });

  test("changes nothing for a page that is not there or a place outside the pages", () => {
    expect(ids(dropPage(four, REVIEW_AT_START, "gone", 0))).toEqual(["p1", "p2", "p3", "p4"]);
    expect(ids(dropPage(four, REVIEW_AT_START, "p1", 4))).toEqual(["p1", "p2", "p3", "p4"]);
    expect(ids(dropPage(four, { selectedId: undefined, hiddenId: "p2" }, "p1", 3))).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
    ]);
  });
});

describe("tileLabel", () => {
  test("gives the place of the page", () => {
    expect(tileLabel(page("p2"), 1, 3)).toBe("Page 2 of 3");
  });

  test("tells that the app did not find the page edges", () => {
    expect(tileLabel(page("p3", true, true), 2, 3)).toBe(
      "Page 3 of 3. The app did not find the page edges.",
    );
  });
});

describe("opensCropAtOnce", () => {
  const marked = page("p1", true, true);

  test("opens the crop editor at once in single mode and after a retake, for a page with no outline (Q20)", () => {
    expect(opensCropAtOnce("single", marked)).toBe(true);
    expect(opensCropAtOnce("retake", marked)).toBe(true);
  });

  test("lets the camera continue in batch mode", () => {
    expect(opensCropAtOnce("batch", marked)).toBe(false);
  });

  test("does not open it for a page with an outline, or with no page", () => {
    expect(opensCropAtOnce("single", page("p1"))).toBe(false);
    expect(opensCropAtOnce("retake", page("p1"))).toBe(false);
    expect(opensCropAtOnce("single", undefined)).toBe(false);
  });
});
