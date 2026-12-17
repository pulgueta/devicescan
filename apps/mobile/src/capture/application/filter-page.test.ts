import { describe, expect, test } from "bun:test";

import type { DraftPage } from "@/library/application/ports";
import { NEW_PAGE_SETTINGS } from "@/library/domain/page";

import { filterBatch, filterBatchPage } from "./filter-page";

function unexpected(): never {
  throw new Error("The app must not start a job.");
}

/** No file or page must change in these tests. */
function fakes(originalFile: string | null = "photo") {
  const page: DraftPage = {
    ...NEW_PAGE_SETTINGS,
    id: "p1",
    imageFile: "page",
    originalFile,
    source: "camera",
    width: 100,
    height: 100,
    cropQuad: {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 100, y: 0 },
      bottomRight: { x: 100, y: 100 },
      bottomLeft: { x: 0, y: 100 },
    },
  };
  return {
    drafts: {
      findDraft: async () => ({ id: "draft", createdAt: new Date(0), pages: [page] }),
      replaceDraftPage: unexpected,
    },
    pipeline: { process: unexpected, preparePreview: unexpected, resize: unexpected },
    workFiles: { path: unexpected, read: unexpected, write: unexpected, remove: unexpected },
    pageFiles: { read: unexpected, write: unexpected, remove: unexpected },
    newId: unexpected,
  };
}

const shadow = { pageId: "p1", removeShadows: false };
const failure = (promise: Promise<unknown>) => promise.then(() => "no error", String);

describe("filterBatchPage", () => {
  test("does no file work when the filter and intensity did not change", async () => {
    await filterBatchPage(fakes(), "draft", "p1", "auto", 1);
  });

  test("refuses an unknown filter before file work", async () => {
    // @ts-expect-error An untyped caller can give a name outside the filter list.
    const result = filterBatchPage(fakes(), "draft", "p1", "unknown", 1);
    expect(await failure(result)).toContain("not a valid filter");
  });

  for (const intensity of [Number.NaN, Infinity, -Infinity, -0.1, 1.1]) {
    test(`refuses the intensity ${intensity} before file work`, async () => {
      expect(await failure(filterBatchPage(fakes(), "draft", "p1", "colour", intensity))).toContain(
        "intensity",
      );
    });
  }

  test("refuses a page outside the open batch", async () => {
    expect(await failure(filterBatchPage(fakes(), "other", "p1", "colour", 1))).toContain(
      "not in the open batch",
    );
    expect(await failure(filterBatchPage(fakes(), "draft", "p2", "colour", 1))).toContain(
      "not in the open batch",
    );
  });

  test("refuses a page with no original photo even when the filter did not change", async () => {
    expect(await failure(filterBatchPage(fakes(null), "draft", "p1", "auto", 1))).toContain(
      "has no original photo",
    );
  });
});

test("the batch filter checks the settings before it reads the draft", async () => {
  const deps = fakes();
  deps.drafts.findDraft = unexpected;
  expect(await failure(filterBatch(deps, "draft", "colour", 1.1, shadow))).toContain("intensity");
  // @ts-expect-error An untyped caller can give an unknown filter.
  expect(await failure(filterBatch(deps, "draft", "unknown", 1, shadow))).toContain(
    "not a valid filter",
  );
});

test("the batch filter refuses another document", async () => {
  expect(await failure(filterBatch(fakes(), "other", "colour", 1, shadow))).toContain("open batch");
});

test("refuses a page that left the batch before Apply", async () => {
  expect(
    await failure(
      filterBatch(fakes(), "draft", "colour", 1, { pageId: "gone", removeShadows: true }),
    ),
  ).toContain("gone");
});
