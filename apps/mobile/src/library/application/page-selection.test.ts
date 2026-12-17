import { expect, test } from "bun:test";

import { pageLabel, pageSelection } from "./page-selection";

const pages = [
  { id: "a", hasOriginal: true },
  { id: "b", hasOriginal: true },
  { id: "c", hasOriginal: true },
];

test("The first page has no previous page. The last page has no next page.", () => {
  expect(pageSelection(pages, undefined)).toMatchObject({ index: 0, previous: null, next: 1 });
  expect(pageSelection(pages, "b")).toMatchObject({ index: 1, previous: 0, next: 2 });
  expect(pageSelection(pages, "c")).toMatchObject({ index: 2, previous: 1, next: null });
});

test("After a new read, keep the page by ID. If it is gone, show the first page.", () => {
  const remaining = pages.slice(1);
  expect(pageSelection(remaining, "b")).toMatchObject({ index: 0, pageId: "b" });
  expect(pageSelection(remaining, "a")).toMatchObject({ index: 0, pageId: "b" });
});

test("The position and the image label start at one.", () => {
  expect(pageSelection(pages, "b").position).toBe("2 of 3");
  expect(pageLabel(1, 3)).toBe("Page 2 of 3");
});

test("Crop needs the original of the selected page. Filter needs all originals.", () => {
  const mixed = [...pages, { id: "d", hasOriginal: false }];
  expect(pageSelection(pages, "a")).toMatchObject({ canCrop: true, canFilter: true });
  expect(pageSelection(mixed, "a")).toMatchObject({ canCrop: true, canFilter: false });
  expect(pageSelection(mixed, "d")).toMatchObject({ canCrop: false, canFilter: false });
});

test("A single page has no adjacent pages.", () => {
  expect(pageSelection(pages.slice(0, 1), "a")).toMatchObject({
    previous: null,
    next: null,
    position: "1 of 1",
  });
});

test("A document with no pages has no page controls or edit actions.", () => {
  expect(pageSelection([], undefined)).toMatchObject({
    pageId: undefined,
    previous: null,
    next: null,
    position: "",
    canCrop: false,
    canFilter: false,
  });
});

test("Give the reason for each action that needs a deleted original.", () => {
  const mixed = [...pages, { id: "d", hasOriginal: false }];
  const hint = "Not available. The original photo of this page is deleted.";
  expect(pageSelection(mixed, "a")).toMatchObject({ cropHint: undefined, filterHint: hint });
  expect(pageSelection(mixed, "d")).toMatchObject({ cropHint: hint, filterHint: hint });
  expect(pageSelection([], undefined)).toMatchObject({
    cropHint: undefined,
    filterHint: undefined,
  });
});
