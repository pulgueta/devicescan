import { describe, expect, test } from "bun:test";

import type { Draft, DraftStore } from "@/library/application/ports";
import type { DocumentEvent } from "@/library/domain/document-event";
import type { Page } from "@/library/domain/page";

import { deleteBatchPage, discardBatch, moveBatchPage, openBatch, saveBatch } from "./batch";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 9, 13, minute));
const failure = (promise: Promise<unknown>) => promise.then(() => "no error", String);

function page(id: string): Page {
  return {
    id,
    imageFile: `page-${id}`,
    originalFile: `original-${id}`,
    filter: "auto",
    filterIntensity: 1,
    removeShadows: false,
    cropQuad: {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 10, y: 0 },
      bottomRight: { x: 10, y: 10 },
      bottomLeft: { x: 0, y: 10 },
    },
    rotation: 0,
    width: 10,
    height: 10,
  };
}

/**
 * A draft store in memory, the page files and the clock. `calls` has each write in its order.
 * `pagesAtDiscard`: the pages that the store has when the discard starts, when they are not the
 * pages of `draft` (a page job can add a page after a read).
 */
function fakes(draft: Draft | null, pagesAtDiscard?: Draft["pages"]) {
  const calls: string[] = [];
  const failAt = new Set<string>();
  const saved: [string, readonly DocumentEvent[]][] = [];
  let open = draft;
  const fail = (step: string) => {
    if (failAt.has(step)) throw new Error(`The step ${step} failed.`);
  };

  const drafts: DraftStore = {
    findDraft: async () => open,
    createDraft: async () => {
      throw new Error("The batch use cases do not make a draft.");
    },
    addDraftPage: async () => {
      throw new Error("The batch use cases do not add a page.");
    },
    saveDraft: async (documentId, eventsFor) => {
      calls.push(`save ${documentId}`);
      fail("save");
      if (open?.id !== documentId)
        throw new Error(`The document ${documentId} is not the open batch.`);
      saved.push([documentId, eventsFor(open)]);
      open = null;
    },
    discardDraft: async (documentId) => {
      calls.push(`discard ${documentId}`);
      fail("discard");
      if (open?.id !== documentId) return [];
      const pages = pagesAtDiscard ?? open.pages;
      open = null;
      return pages.map(({ imageFile, originalFile }) => ({ imageFile, originalFile }));
    },
    replaceDraftPage: async () => {
      throw new Error("The batch use cases do not replace a page.");
    },
    deleteDraftPage: async (documentId, pageId) => {
      calls.push(`delete ${pageId} of ${documentId}`);
      fail("delete");
      const removed =
        open?.id === documentId ? open.pages.find((item) => item.id === pageId) : null;
      if (!open || !removed) return null;
      open = { ...open, pages: open.pages.filter((item) => item.id !== pageId) };
      return { imageFile: removed.imageFile, originalFile: removed.originalFile };
    },
    reorderDraftPages: async (documentId, pageIds) => {
      calls.push(`reorder ${documentId} ${pageIds.join(" ")}`);
      fail("reorder");
      if (open?.id !== documentId)
        throw new Error(`The document ${documentId} is not the open batch.`);
      const byId = new Map(open.pages.map((item) => [item.id, item]));
      open = {
        ...open,
        pages: pageIds.map((id) => byId.get(id)).filter((item) => item !== undefined),
      };
    },
  };
  const pageFiles = {
    remove: async (name: string) => {
      calls.push(`remove ${name}`);
      fail(`remove ${name}`);
    },
  };

  return {
    deps: { drafts, pageFiles, now: () => at(30) },
    calls,
    failAt,
    saved,
    draft: () => open,
  };
}

const draftOf = (sources: Draft["pages"][number]["source"][]): Draft => ({
  id: "draft",
  createdAt: at(2),
  pages: sources.map((source, index) => ({ ...page(`p${index + 1}`), source })),
});

/** The draft with no original photo for the page. */
const withNoOriginal = (draft: Draft, pageId: string): Draft => ({
  ...draft,
  pages: draft.pages.map((item) => (item.id === pageId ? { ...item, originalFile: null } : item)),
});

describe("openBatch", () => {
  test("gives nothing when no batch is open", async () => {
    expect(await openBatch(fakes(null).deps)).toBeNull();
  });

  test("gives the pages of the open batch in their order, with their thumbnail files", async () => {
    expect(await openBatch(fakes(draftOf(["camera", "import"])).deps)).toEqual({
      documentId: "draft",
      pages: [
        {
          id: "p1",
          imageFile: "page-p1",
          thumbnailFile: "page-p1.thumbnail",
          filter: "auto",
          filterIntensity: 1,
          hasOriginal: true,
          noOutlineFound: false,
        },
        {
          id: "p2",
          imageFile: "page-p2",
          thumbnailFile: "page-p2.thumbnail",
          filter: "auto",
          filterIntensity: 1,
          hasOriginal: true,
          noOutlineFound: false,
        },
      ],
    });
  });

  test("tells which pages have no original photo", async () => {
    const draft = withNoOriginal(draftOf(["camera", "camera"]), "p2");

    expect((await openBatch(fakes(draft).deps))?.pages.map((item) => item.hasOriginal)).toEqual([
      true,
      false,
    ]);
  });

  test("tells which pages have no outline that the detector found", async () => {
    const draft = draftOf(["camera", "camera"]);
    const [first, second] = draft.pages;
    if (!first || !second) throw new Error("The draft has two pages.");
    const marked: Draft = { ...draft, pages: [first, { ...second, noOutlineFound: true }] };

    expect((await openBatch(fakes(marked).deps))?.pages.map((item) => item.noOutlineFound)).toEqual(
      [false, true],
    );
  });
});

describe("saveBatch", () => {
  for (const [filter, expected] of [
    ["auto", true],
    ["original", false],
  ] as const) {
    test(`records shadowsRemoved as ${expected} when only a page with ${filter} has the switch on`, async () => {
      const draft = draftOf(["camera", "import"]);
      const second = draft.pages[1];
      if (!second) throw new Error("The draft needs two pages.");
      second.filter = filter;
      second.removeShadows = true;
      const { deps, saved } = fakes(draft);
      await saveBatch(deps, "draft");
      expect(saved[0]?.[1][1]).toMatchObject({ kind: "processed", shadowsRemoved: expected });
    });
  }

  test("saves the batch with the events captured, processed and encrypted", async () => {
    const { deps, saved } = fakes(draftOf(["camera", "import", "camera"]));

    await saveBatch(deps, "draft");

    expect(saved).toEqual([
      [
        "draft",
        [
          // The time of the capture is the start of the batch; the other steps are at the save.
          {
            kind: "captured",
            documentId: "draft",
            occurredAt: at(2),
            pageCount: 3,
            source: "camera",
          },
          { kind: "processed", documentId: "draft", occurredAt: at(30), shadowsRemoved: false },
          { kind: "encrypted", documentId: "draft", occurredAt: at(30) },
        ],
      ],
    ]);
  });

  test("records the source import when each page is an import", async () => {
    const { deps, saved } = fakes(draftOf(["import", "import"]));

    await saveBatch(deps, "draft");

    expect(saved[0]?.[1][0]).toMatchObject({ kind: "captured", pageCount: 2, source: "import" });
  });

  test("saves nothing when the document is not the open batch", async () => {
    const { deps, saved, draft } = fakes(draftOf(["camera"]));

    expect(await failure(saveBatch(deps, "other"))).toBe(
      "Error: The document other is not the open batch.",
    );
    expect(await failure(saveBatch(fakes(null).deps, "draft"))).toBe(
      "Error: The document draft is not the open batch.",
    );
    expect(saved).toEqual([]);
    expect(draft()?.id).toBe("draft");
  });
});

describe("discardBatch", () => {
  test("removes the rows of the batch first, then the three page files of each page", async () => {
    const { deps, calls, draft } = fakes(draftOf(["camera", "import"]));

    await discardBatch(deps, "draft");

    expect(calls).toEqual([
      "discard draft",
      "remove page-p1",
      "remove original-p1",
      "remove page-p1.thumbnail",
      "remove page-p2",
      "remove original-p2",
      "remove page-p2.thumbnail",
    ]);
    expect(draft()).toBeNull();
  });

  test("removes the other files when the remove of one file fails", async () => {
    const { deps, calls, failAt } = fakes(draftOf(["camera", "camera"]));
    failAt.add("remove page-p1");

    await discardBatch(deps, "draft");

    expect(calls.filter((call) => call.startsWith("remove"))).toHaveLength(6);
  });

  test("removes no file when the rows are not removed", async () => {
    const { deps, calls, failAt } = fakes(draftOf(["camera"]));
    failAt.add("discard");

    expect(await failure(discardBatch(deps, "draft"))).toBe("Error: The step discard failed.");
    expect(calls).toEqual(["discard draft"]);
  });

  test("removes only the files that the store gave back with the removed rows", async () => {
    // The store removed the row of a page p2 that a read before the discard did not show.
    const { deps, calls } = fakes(draftOf(["camera"]), draftOf(["camera", "import"]).pages);

    await discardBatch(deps, "draft");

    expect(calls).toEqual([
      "discard draft",
      "remove page-p1",
      "remove original-p1",
      "remove page-p1.thumbnail",
      "remove page-p2",
      "remove original-p2",
      "remove page-p2.thumbnail",
    ]);
  });

  test("removes no file when the document is not the open batch", async () => {
    const { deps, calls, draft } = fakes(draftOf(["camera"]));

    await discardBatch(deps, "other");

    expect(calls).toEqual(["discard other"]);
    expect(draft()?.id).toBe("draft");
  });
});

describe("deleteBatchPage", () => {
  test("deletes the row first, then the three page files of the page", async () => {
    const { deps, calls, draft } = fakes(draftOf(["camera", "import", "camera"]));

    await deleteBatchPage(deps, "draft", "p2");

    expect(calls).toEqual([
      "delete p2 of draft",
      "remove page-p2",
      "remove original-p2",
      "remove page-p2.thumbnail",
    ]);
    expect(draft()?.pages.map((item) => item.id)).toEqual(["p1", "p3"]);
  });

  test("removes no original file for a page with no original", async () => {
    const { deps, calls } = fakes(withNoOriginal(draftOf(["camera"]), "p1"));

    await deleteBatchPage(deps, "draft", "p1");

    expect(calls).toEqual(["delete p1 of draft", "remove page-p1", "remove page-p1.thumbnail"]);
  });

  test("removes no file when the store deleted no row: a saved document or an unknown page", async () => {
    const { deps, calls } = fakes(draftOf(["camera"]));

    await deleteBatchPage(deps, "other", "p1");
    await deleteBatchPage(deps, "draft", "unknown");

    expect(calls).toEqual(["delete p1 of other", "delete unknown of draft"]);
  });

  test("removes no file when the row is not deleted", async () => {
    const { deps, calls, failAt } = fakes(draftOf(["camera"]));
    failAt.add("delete");

    expect(await failure(deleteBatchPage(deps, "draft", "p1"))).toBe(
      "Error: The step delete failed.",
    );
    expect(calls).toEqual(["delete p1 of draft"]);
  });

  test("removes the other files when the remove of one file fails", async () => {
    const { deps, calls, failAt } = fakes(draftOf(["camera"]));
    failAt.add("remove page-p1");

    await deleteBatchPage(deps, "draft", "p1");

    expect(calls.filter((call) => call.startsWith("remove"))).toHaveLength(3);
  });
});

describe("moveBatchPage", () => {
  test("writes the order with the page one place to the left or to the right", async () => {
    const { deps, calls } = fakes(draftOf(["camera", "camera", "camera"]));

    await moveBatchPage(deps, "draft", "p2", -1);
    await moveBatchPage(deps, "draft", "p2", 1);

    expect(calls).toEqual(["reorder draft p2 p1 p3", "reorder draft p1 p2 p3"]);
  });

  test("moves the first page to the right and the last page to the left", async () => {
    const { deps, calls } = fakes(draftOf(["camera", "camera", "camera"]));

    await moveBatchPage(deps, "draft", "p1", 1);
    await moveBatchPage(deps, "draft", "p3", -1);

    expect(calls).toEqual(["reorder draft p2 p1 p3", "reorder draft p2 p3 p1"]);
  });

  test("moves a page over more than one place: first to last, last to first, from the middle", async () => {
    const { deps, calls } = fakes(draftOf(["camera", "camera", "camera", "camera"]));

    // The fake keeps each new order.
    await moveBatchPage(deps, "draft", "p1", 3);
    await moveBatchPage(deps, "draft", "p1", -3);
    await moveBatchPage(deps, "draft", "p2", 2);

    expect(calls).toEqual([
      "reorder draft p2 p3 p4 p1",
      "reorder draft p1 p2 p3 p4",
      "reorder draft p1 p3 p4 p2",
    ]);
    expect(await failure(moveBatchPage(deps, "draft", "p3", 3))).toBe(
      "Error: The page p3 cannot move to that place.",
    );
    expect(calls).toHaveLength(3);
  });

  test("refuses a move past an end, and writes nothing", async () => {
    const { deps, calls } = fakes(draftOf(["camera", "camera"]));

    expect(await failure(moveBatchPage(deps, "draft", "p1", -1))).toBe(
      "Error: The page p1 cannot move to that place.",
    );
    expect(await failure(moveBatchPage(deps, "draft", "p2", 1))).toBe(
      "Error: The page p2 cannot move to that place.",
    );
    expect(calls).toEqual([]);
  });

  test("refuses a page that is not in the open batch, and writes nothing", async () => {
    const { deps, calls } = fakes(draftOf(["camera", "camera"]));

    expect(await failure(moveBatchPage(deps, "other", "p1", 1))).toBe(
      "Error: The page p1 is not in the open batch.",
    );
    expect(await failure(moveBatchPage(deps, "draft", "unknown", 1))).toBe(
      "Error: The page unknown is not in the open batch.",
    );
    expect(calls).toEqual([]);
  });
});
