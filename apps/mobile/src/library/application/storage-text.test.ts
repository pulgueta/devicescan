import { expect, test } from "bun:test";

import { deleteDocumentText, originalsResult, originalsView } from "./storage-text";

test("show no delete button when the original photos use no space", () => {
  expect(originalsView(0)).toEqual({ kind: "empty", text: "No original photos." });
});

test("show the space of original photos, even for less than 0.1 MB", () => {
  expect(originalsView(1)).toEqual({
    kind: "ready",
    text: "Less than 0.1 MB. The app uses them to change the crop and the filter of saved pages.",
  });
  expect(originalsView(48_300_000)).toEqual({
    kind: "ready",
    text: "48.3 MB. The app uses them to change the crop and the filter of saved pages.",
  });
});

test("give the label during the read and the error if the read fails", () => {
  expect(originalsView(undefined)).toEqual({
    kind: "loading",
    text: "Reading the space of original photos.",
  });
  expect(originalsView(null)).toEqual({
    kind: "failed",
    text: "The app could not read the space of original photos.",
  });
});

test("show only the space that the delete made free", () => {
  expect(originalsResult({ bytes: 48_300_000 })).toBe(
    "Original photos deleted. 48.3 MB is free now.",
  );
  expect(originalsResult({ bytes: 0 })).toBe(
    "Original photos deleted. Less than 0.1 MB is free now.",
  );
});

test("give no free space if the delete fails", () => {
  expect(originalsResult(null)).toBe("The original photos were not deleted. Try again.");
});

test("ask before the app deletes a document with one page", () => {
  expect(deleteDocumentText(1)).toBe(
    "The app deletes this document and its page from the phone. You cannot get it back.",
  );
});

test("give the number of pages when the document has more than one page", () => {
  expect(deleteDocumentText(3)).toBe(
    "The app deletes this document and its 3 pages from the phone. You cannot get them back.",
  );
});
