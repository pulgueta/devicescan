import { describe, expect, test } from "bun:test";

import { newPageFileNames, thumbnailFileOf } from "./page-file-names";

describe("thumbnailFileOf", () => {
  test("derives the thumbnail name from the name of the page image", () => {
    expect(thumbnailFileOf("page-1f2e")).toBe("page-1f2e.thumbnail");
  });
});

describe("newPageFileNames", () => {
  test("gives a new name for the page image and for the original, and the thumbnail of the page", () => {
    const ids = ["a1", "b2"];
    const names = newPageFileNames(() => ids.shift() ?? "");

    expect(names).toEqual({
      imageFile: "page-a1",
      originalFile: "original-b2",
      thumbnailFile: "page-a1.thumbnail",
    });
  });

  test("gives different names for each call", () => {
    let count = 0;
    const newId = () => String(++count);

    expect(newPageFileNames(newId)).not.toEqual(newPageFileNames(newId));
  });
});
