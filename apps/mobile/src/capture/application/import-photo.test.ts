import { describe, expect, test } from "bun:test";

import type { Quad } from "@/imaging/application/ports";
import type { Draft, NewDocument } from "@/library/application/ports";
import type { CaptureSource } from "@/library/domain/document-event";
import { PDF_PAGE_SETTINGS } from "@/library/domain/page";
import type { Page } from "@/library/domain/page";

import type { Batch } from "./batch";
import { ImportFileError } from "./document-import";
import { importImages } from "./import-images";
import {
  addPageToBatch,
  importCameraPhoto,
  importErrorReason,
  importPickedPhoto,
  retakeBatchPage,
} from "./import-photo";
import type { ImportPhotoDeps } from "./import-photo";

const bytesOf = (text: string) => new TextEncoder().encode(text);
const textOf = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);
const nameOf = (path: string) => path.replace("/work/", "");
const failure = (promise: Promise<unknown>) => promise.then(() => "no error", String);

/** The outline that the fake detector finds, in the upright 4032 x 3024 photo. */
const outline: Quad = {
  topLeft: { x: 410, y: 160 },
  topRight: { x: 3620, y: 230 },
  bottomRight: { x: 3700, y: 2890 },
  bottomLeft: { x: 350, y: 2810 },
};

/**
 * Fakes of all ports. `calls` has each call in its order. The detector of `process` finds
 * `detected`, or no outline for null.
 */
function fakes(detected: Quad | null = outline) {
  const calls: string[] = [];
  const filters: [string, number, boolean][] = [];
  const work = new Map<string, Uint8Array>([
    ["photo-0.jpg", bytesOf("photo")],
    ["photo-1.jpg", bytesOf("photo")],
  ]);
  const stored = new Map<string, Uint8Array>();
  const created: [NewDocument, Page, CaptureSource][] = [];
  let draft: Draft | null = null;
  const failAt = new Set<string>();
  let ids = 0;
  let clock = Date.UTC(2026, 11, 9, 13, 2);

  const fail = (step: string) => {
    if (failAt.has(step)) throw new Error(`The step ${step} failed.`);
  };

  const deps: ImportPhotoDeps = {
    pipeline: {
      preparePreview: async (input, quad, output, edge) => {
        calls.push(`crop ${nameOf(input)} ${JSON.stringify(quad)} ${edge}`);
        work.set(nameOf(output), bytesOf("page"));
        return { width: 4032, height: 3024, decodeMs: 1, perspectiveMs: 1, encodeMs: 1 };
      },
      process: async (input, corners, output, filter, intensity, removeShadows) => {
        filters.push([filter, intensity, removeShadows]);
        calls.push(`process ${nameOf(input)} ${JSON.stringify(corners)} ${nameOf(output)}`);
        fail("process");
        work.set(nameOf(output), bytesOf("page"));
        return {
          decodeMs: 1,
          perspectiveMs: 1,
          enhanceMs: 1,
          filterMs: 1,
          autoChoice: filter === "auto" ? "colour" : filter,
          blurry: false,
          glare: false,
          encodeMs: 1,
          // The page has its own size: the crop and the perspective change the size.
          width: 2480,
          height: 3508,
          sourceWidth: 4032,
          sourceHeight: 3024,
          workingWidth: 4032,
          workingHeight: 3024,
          // The pipeline runs the detector only when the caller gives no corners.
          detect:
            corners === null
              ? { corners: detected, confidence: detected ? 0.95 : 0.3, detectMs: 1 }
              : null,
        };
      },
      resize: async (input, output, maxEdge) => {
        calls.push(`resize ${nameOf(input)} ${nameOf(output)} ${maxEdge}`);
        fail("resize");
        work.set(nameOf(output), bytesOf("thumbnail"));
        return { width: 400, height: 300, totalMs: 1 };
      },
    },
    workFiles: {
      path: (name) => `/work/${name}`,
      read: async (name) => {
        const bytes = work.get(name);
        if (bytes === undefined) throw new Error(`No work file ${name}.`);
        return bytes;
      },
      remove: async (name) => {
        work.delete(name);
      },
    },
    pageFiles: {
      write: async (name, bytes) => {
        calls.push(`write ${name}`);
        fail(`write ${name}`);
        stored.set(name, bytes);
      },
      read: async () => {
        throw new Error("The import does not read page files.");
      },
      remove: async (name) => {
        calls.push(`remove ${name}`);
        stored.delete(name);
      },
      removeTemporaryFiles: async () => 0,
    },
    // The draft store in memory. Only the writes are in `calls`.
    drafts: {
      findDraft: async () => draft,
      createDraft: async (document, page, source) => {
        calls.push("create draft");
        fail("create draft");
        created.push([document, page, source]);
        draft = { id: document.id, createdAt: document.createdAt, pages: [{ ...page, source }] };
      },
      addDraftPage: async (documentId, page, source) => {
        calls.push(`add page to ${documentId}`);
        fail("add page");
        if (draft?.id !== documentId) throw new Error("Not the draft.");
        draft = { ...draft, pages: [...draft.pages, { ...page, source }] };
      },
      saveDraft: async () => {
        throw new Error("A page job does not save the batch.");
      },
      discardDraft: async () => {
        throw new Error("A page job does not discard the batch.");
      },
      replaceDraftPage: async (documentId, page, source) => {
        calls.push(`replace ${page.id} in ${documentId}`);
        fail("replace");
        const old = draft?.id === documentId ? draft.pages.find((p) => p.id === page.id) : null;
        if (!draft || !old) throw new Error(`The page ${page.id} is not in the open batch.`);
        draft = {
          ...draft,
          pages: draft.pages.map((p) => (p.id === page.id ? { ...page, source } : p)),
        };
        return { imageFile: old.imageFile, originalFile: old.originalFile };
      },
      deleteDraftPage: async () => {
        throw new Error("A page job does not delete a page.");
      },
      reorderDraftPages: async () => {
        throw new Error("A page job does not change the order.");
      },
    },
    newId: () => `id${++ids}`,
    // Each reading of the clock is one minute after the reading before it.
    now: () => new Date((clock += 60_000) - 60_000),
    utcOffsetAt: () => 60,
  };

  return { deps, calls, filters, work, stored, created, failAt, draft: () => draft };
}

const fullFrame: Quad = {
  topLeft: { x: 0, y: 0 },
  topRight: { x: 4032, y: 0 },
  bottomRight: { x: 4032, y: 3024 },
  bottomLeft: { x: 0, y: 3024 },
};

const at = (minute: number) => new Date(Date.UTC(2026, 11, 9, 13, minute));

/** The batch with one page, as the first page of a batch gives it. */
const firstBatch: Batch = {
  documentId: "id5",
  pages: [
    {
      id: "id1",
      imageFile: "page-id3",
      thumbnailFile: "page-id3.thumbnail",
      filter: "auto",
      filterIntensity: 1,
      hasOriginal: true,
      noOutlineFound: false,
    },
  ],
};

describe("addPageToBatch", () => {
  for (const [source, blurry, glare, quality] of [
    ["camera", true, false, "blur"],
    ["import", false, true, "glare"],
    ["import", true, true, "both"],
    ["camera", false, false, undefined],
  ] as const) {
    test(`gives the quality result ${quality ?? "none"} for a photo from ${source}`, async () => {
      const { deps } = fakes();
      const process = deps.pipeline.process;
      deps.pipeline.process = async (...args) => ({ ...(await process(...args)), blurry, glare });

      const batch = await addPageToBatch(deps, "photo-0.jpg", source);

      expect(batch.pages[0]?.quality).toBe(quality);
    });
  }

  for (const source of ["camera", "import"] as const) {
    test(`a new page from ${source} uses the filter and intensity of the first page`, async () => {
      const { deps, draft, filters } = await batchOfTwo();
      const first = draft()?.pages[0];
      if (!first) throw new Error("The first page is missing.");
      first.filter = "black-and-white";
      first.filterIntensity = 0.3;
      first.removeShadows = true;
      const batch = await addPageToBatch(deps, "photo-2.jpg", source);
      expect(filters.at(-1)).toEqual(["black-and-white", 0.3, false]);
      expect(draft()?.pages[2]?.removeShadows).toBe(false);
      expect(batch.pages[2]).toMatchObject({ filter: "black-and-white", filterIntensity: 0.3 });
    });
  }

  test("the first photo after PDF pages starts with Auto and shadow removal off", async () => {
    const { deps, draft, filters } = await batchOfTwo();
    for (const item of draft()?.pages ?? []) {
      item.isPdf = true;
      item.filter = "original";
    }
    await addPageToBatch(deps, "photo-2.jpg", "import");
    expect(filters.at(-1)).toEqual(["auto", 1, false]);
  });

  test("a new photo and a retake use the first photo settings when a PDF page is first", async () => {
    const { deps, draft, filters, work } = await batchOfTwo();
    work.set("photo-3.jpg", bytesOf("photo"));
    const [first, second] = draft()?.pages ?? [];
    if (!first || !second) throw new Error("The draft needs two pages.");
    first.isPdf = true;
    first.filter = "original";
    second.filter = "colour";
    second.filterIntensity = 0.6;
    second.removeShadows = true;
    await addPageToBatch(deps, "photo-2.jpg", "camera");
    await retakeBatchPage(deps, "photo-3.jpg", "import", first.id);
    expect(filters.slice(-2)).toEqual([
      ["colour", 0.6, false],
      ["colour", 0.6, false],
    ]);
    expect(draft()?.pages[0]?.isPdf).toBeUndefined();
  });

  test("removes the new photo when the draft read fails", async () => {
    const { deps, work, filters } = fakes();
    deps.drafts.findDraft = async () => {
      throw new Error("Cannot read the draft.");
    };
    expect(await failure(addPageToBatch(deps, "photo-0.jpg", "camera"))).toContain("Cannot read");
    expect(work.has("photo-0.jpg")).toBe(false);
    expect(filters).toEqual([]);
  });

  test("makes the page in one pipeline call that finds the outline, then the thumbnail, stores the files, then writes the row", async () => {
    const { deps, calls, filters } = fakes();

    await addPageToBatch(deps, "photo-0.jpg", "import");

    expect(filters).toEqual([["auto", 1, false]]);
    // id1 is the page, id2 the work files, id3 and id4 the page files, id5 the draft. The photo is
    // decoded one time: the call with no corners finds the outline and makes the page.
    expect(calls).toEqual([
      "process photo-0.jpg null id2-page.jpg",
      "resize id2-page.jpg id2-thumbnail.jpg 400",
      "write page-id3",
      "write original-id4",
      "write page-id3.thumbnail",
      "create draft",
    ]);
  });

  test("stores the page, the original photo and the thumbnail, each encrypted by the page files", async () => {
    const { deps, stored } = fakes();

    await addPageToBatch(deps, "photo-0.jpg", "import");

    expect([...stored].map(([name, bytes]) => [name, textOf(bytes)])).toEqual([
      ["page-id3", "page"],
      ["original-id4", "photo"],
      ["page-id3.thumbnail", "thumbnail"],
    ]);
  });

  test("makes the draft document with the first page, and gives the batch", async () => {
    const { deps, created } = fakes();

    const batch = await addPageToBatch(deps, "photo-0.jpg", "import");

    expect(batch).toEqual(firstBatch);
    // The time of the draft is the start of the first page. A draft has no event.
    expect(created).toEqual([
      [
        { id: "id5", title: "Scan 9 Dec 2026, 14:02", docType: "other", createdAt: at(2) },
        {
          id: "id1",
          imageFile: "page-id3",
          originalFile: "original-id4",
          filter: "auto",
          filterIntensity: 1,
          removeShadows: false,
          cropQuad: outline,
          rotation: 0,
          width: 2480,
          height: 3508,
        },
        "import",
      ],
    ]);
  });

  test("adds each next page after the last page of the draft", async () => {
    const { deps, calls } = fakes();
    await addPageToBatch(deps, "photo-0.jpg", "import");

    const batch = await addPageToBatch(deps, "photo-1.jpg", "camera");

    expect(calls.at(-1)).toBe("add page to id5");
    expect(batch).toEqual({
      documentId: "id5",
      pages: [
        ...firstBatch.pages,
        {
          id: "id6",
          imageFile: "page-id8",
          thumbnailFile: "page-id8.thumbnail",
          filter: "auto",
          filterIntensity: 1,
          hasOriginal: true,
          noOutlineFound: false,
        },
      ],
    });
  });

  test("keeps the full photo and records it when the detector finds no outline", async () => {
    const { deps, calls, created } = fakes(null);

    const batch = await addPageToBatch(deps, "photo-0.jpg", "import");

    expect(calls[0]).toBe("process photo-0.jpg null id2-page.jpg");
    expect(created[0]?.[1]).toEqual(
      expect.objectContaining({ cropQuad: fullFrame, noOutlineFound: true }),
    );
    // The scan screen opens the crop editor in single mode for this page (Q20).
    expect(batch.pages[0]?.noOutlineFound).toBe(true);
  });

  test("leaves no plain file in the work folder", async () => {
    const { deps, work } = fakes();

    await addPageToBatch(deps, "photo-0.jpg", "import");

    expect([...work.keys()]).toEqual(["photo-1.jpg"]);
  });

  for (const step of ["process", "resize"]) {
    test(`stores nothing and removes the plain files when the pipeline step ${step} fails`, async () => {
      const { deps, calls, work, stored, created, failAt } = fakes();
      failAt.add(step);

      expect(await failure(addPageToBatch(deps, "photo-0.jpg", "import"))).toBe(
        `Error: The step ${step} failed.`,
      );

      expect(calls.filter((call) => call.startsWith("write"))).toEqual([]);
      expect([...stored.keys()]).toEqual([]);
      expect(created).toEqual([]);
      expect([...work.keys()]).toEqual(["photo-1.jpg"]);
    });
  }

  test("removes the page files of this call when a page file write fails", async () => {
    const { deps, calls, stored, created, failAt } = fakes();
    failAt.add("write page-id3.thumbnail");

    expect(await failure(addPageToBatch(deps, "photo-0.jpg", "import"))).toBe(
      `Error: The step write page-id3.thumbnail failed.`,
    );

    expect(calls.slice(-2)).toEqual(["remove page-id3", "remove original-id4"]);
    expect([...stored.keys()]).toEqual([]);
    expect(created).toEqual([]);
  });

  test("removes the page files of this call when the database write fails", async () => {
    const { deps, calls, work, stored, failAt } = fakes();
    failAt.add("create draft");

    expect(await failure(addPageToBatch(deps, "photo-0.jpg", "import"))).toBe(
      `Error: The step create draft failed.`,
    );

    expect(calls.slice(-3)).toEqual([
      "remove page-id3",
      "remove original-id4",
      "remove page-id3.thumbnail",
    ]);
    expect([...stored.keys()]).toEqual([]);
    expect([...work.keys()]).toEqual(["photo-1.jpg"]);
  });

  test("keeps the earlier pages of the batch when a next page fails", async () => {
    const { deps, stored, failAt, draft } = fakes();
    await addPageToBatch(deps, "photo-0.jpg", "camera");
    failAt.add("add page");

    expect(await failure(addPageToBatch(deps, "photo-1.jpg", "camera"))).toBe(
      `Error: The step add page failed.`,
    );

    expect([...stored.keys()]).toEqual(["page-id3", "original-id4", "page-id3.thumbnail"]);
    expect(draft()?.pages.map((draftPage) => draftPage.id)).toEqual(["id1"]);
  });

  test("reports the first error when a clean-up step also fails", async () => {
    const { deps, failAt } = fakes();
    failAt.add("create draft");
    deps.pageFiles.remove = async () => {
      throw new Error("The remove failed.");
    };
    deps.workFiles.remove = async () => {
      throw new Error("The remove failed.");
    };

    expect(await failure(addPageToBatch(deps, "photo-0.jpg", "import"))).toBe(
      `Error: The step create draft failed.`,
    );
  });
});

/** A batch with two pages (id1 and id6), and a new photo `photo-2.jpg` in the work folder. */
async function batchOfTwo() {
  const all = fakes();
  await addPageToBatch(all.deps, "photo-0.jpg", "camera");
  await addPageToBatch(all.deps, "photo-1.jpg", "camera");
  all.work.set("photo-2.jpg", bytesOf("new photo"));
  all.calls.length = 0;
  return all;
}

describe("retakeBatchPage", () => {
  test("keeps shadow removal on when the first page has it off", async () => {
    const { deps, filters, draft } = await batchOfTwo();
    const [first, second] = draft()?.pages ?? [];
    if (!first || !second) throw new Error("The draft needs two pages.");
    first.removeShadows = false;
    second.removeShadows = true;
    await retakeBatchPage(deps, "photo-2.jpg", "import", second.id);
    expect(filters.at(-1)).toEqual(["auto", 1, true]);
    expect(draft()?.pages[1]?.removeShadows).toBe(true);
  });

  test("keeps the filter and intensity but resets the crop and turn", async () => {
    const { deps, filters, draft } = await batchOfTwo();
    const old = draft()?.pages[1];
    if (!old) throw new Error("The second page is missing.");
    old.filter = "whiteboard";
    old.filterIntensity = 0.6;
    old.removeShadows = false;
    old.cropQuad = fullFrame;
    old.rotation = 90;

    const batch = await retakeBatchPage(deps, "photo-2.jpg", "camera", "id6");

    expect(filters.at(-1)).toEqual(["whiteboard", 0.6, false]);
    expect(draft()?.pages[1]).toMatchObject({
      filter: "whiteboard",
      filterIntensity: 0.6,
      removeShadows: false,
      cropQuad: outline,
      rotation: 0,
    });
    expect(batch.pages[1]).toMatchObject({ filter: "whiteboard", filterIntensity: 0.6 });
  });

  test("removes the new photo when the draft read fails", async () => {
    const { deps, work } = await batchOfTwo();
    deps.drafts.findDraft = async () => {
      throw new Error("The read failed.");
    };

    expect(await failure(retakeBatchPage(deps, "photo-2.jpg", "camera", "id1"))).toBe(
      "Error: The read failed.",
    );
    expect([...work.keys()]).toEqual([]);
  });

  test("makes the new page, stores its files with new names, changes the row, then removes the old files", async () => {
    const { deps, calls } = await batchOfTwo();

    await retakeBatchPage(deps, "photo-2.jpg", "import", "id1");

    // id10 is the work files, id11 and id12 the new page files.
    expect(calls).toEqual([
      "process photo-2.jpg null id10-page.jpg",
      "resize id10-page.jpg id10-thumbnail.jpg 400",
      "write page-id11",
      "write original-id12",
      "write page-id11.thumbnail",
      "replace id1 in id5",
      "remove page-id3",
      "remove original-id4",
      "remove page-id3.thumbnail",
    ]);
  });

  test("uses the new photo for quality when the person kept the first photo", async () => {
    const { deps, draft } = await batchOfTwo();
    const first = draft()?.pages[0];
    if (!first) throw new Error("The first page is missing.");
    first.quality = "kept";
    const process = deps.pipeline.process;
    deps.pipeline.process = async (...args) => ({ ...(await process(...args)), glare: true });

    const batch = await retakeBatchPage(deps, "photo-2.jpg", "camera", first.id);

    expect(batch.pages[0]?.quality).toBe("glare");
  });

  test("keeps the page id and its place, and gives the batch with the new page", async () => {
    const { deps, draft, stored } = await batchOfTwo();

    const batch = await retakeBatchPage(deps, "photo-2.jpg", "import", "id1");

    expect(batch.pages.map((item) => [item.id, item.imageFile])).toEqual([
      ["id1", "page-id11"],
      ["id6", "page-id8"],
    ]);
    expect(draft()?.pages[0]).toMatchObject({
      id: "id1",
      originalFile: "original-id12",
      cropQuad: outline,
      rotation: 0,
      source: "import",
    });
    expect(textOf(stored.get("original-id12"))).toBe("new photo");
    expect(stored.has("page-id3")).toBe(false);
  });

  test("starts with no turn and the full photo when the detector finds no outline", async () => {
    const { deps, draft } = await batchOfTwo();
    const process = deps.pipeline.process;
    deps.pipeline.process = async (...args) => ({
      ...(await process(...args)),
      detect: { corners: null, confidence: 0.3, detectMs: 1 },
    });

    await retakeBatchPage(deps, "photo-2.jpg", "camera", "id6");

    expect(draft()?.pages[1]).toMatchObject({ cropQuad: fullFrame, noOutlineFound: true });
  });

  test("keeps the old page and its files when the row does not change, and removes the new files", async () => {
    const { deps, calls, stored, failAt, draft, work } = await batchOfTwo();
    failAt.add("replace");

    expect(await failure(retakeBatchPage(deps, "photo-2.jpg", "camera", "id1"))).toBe(
      "Error: The step replace failed.",
    );

    expect(calls.slice(-3)).toEqual([
      "remove page-id11",
      "remove original-id12",
      "remove page-id11.thumbnail",
    ]);
    expect([...stored.keys()]).toEqual([
      "page-id3",
      "original-id4",
      "page-id3.thumbnail",
      "page-id8",
      "original-id9",
      "page-id8.thumbnail",
    ]);
    expect(draft()?.pages[0]?.imageFile).toBe("page-id3");
    expect([...work.keys()]).toEqual([]);
  });

  test("refuses a page that is not in the batch, and keeps no new file", async () => {
    const { deps, stored } = await batchOfTwo();
    const before = [...stored.keys()];

    expect(await failure(retakeBatchPage(deps, "photo-2.jpg", "camera", "unknown"))).toBe(
      "Error: The page unknown is not in the open batch.",
    );
    expect([...stored.keys()]).toEqual(before);
  });

  test("refuses a retake when no batch is open, and keeps no new file", async () => {
    const { deps, stored, calls } = fakes();

    expect(await failure(retakeBatchPage(deps, "photo-0.jpg", "camera", "id1"))).toBe(
      "Error: No batch is open.",
    );
    expect([...stored.keys()]).toEqual([]);
    expect(calls.filter((call) => call.startsWith("replace"))).toEqual([]);
  });

  test("replaces the page with the photo of the camera or of the picker", async () => {
    const camera = await batchOfTwo();
    camera.work.set("photo-0.jpg", bytesOf("camera photo"));
    const fromCamera = await importCameraPhoto(
      withCamera(camera.deps, camera.calls),
      undefined,
      "id6",
    );
    const picked = await batchOfTwo();
    const fromPicker = await importPickedPhoto(
      { ...picked.deps, picker: { pickPhoto: async () => "photo-2.jpg" } },
      undefined,
      "id6",
    );

    expect(fromCamera).toMatchObject({ outcome: "added" });
    expect(camera.calls).toContain("replace id6 in id5");
    expect(camera.draft()?.pages.map((item) => item.source)).toEqual(["camera", "camera"]);
    expect(fromPicker).toMatchObject({ outcome: "added" });
    expect(picked.draft()?.pages.map((item) => item.source)).toEqual(["camera", "import"]);
    expect(picked.draft()?.pages).toHaveLength(2);
  });
});

describe("importErrorReason", () => {
  test("knows a file that the pipeline cannot decode", () => {
    expect(
      importErrorReason(new Error("Cannot decode the file /work/a.heic: unknown image type.")),
    ).toBe("unsupported");
  });

  test("knows a photo that is too large for the pipeline", () => {
    expect(
      importErrorReason(
        new Error(
          "The photo is too large to open. The decode needs approximately 769 MB of memory. The maximum is 400 MB.",
        ),
      ),
    ).toBe("too-large");
    expect(
      importErrorReason(
        new Error("The image size 10000 x 10000 is too large. The maximum is 64 megapixels."),
      ),
    ).toBe("too-large");
  });

  test("gives other for all other errors", () => {
    expect(importErrorReason(new Error("The step create draft failed."))).toBe("other");
    expect(importErrorReason("not an error")).toBe("other");
  });
});

describe("importPickedPhoto", () => {
  test("does nothing when the person cancels the picker", async () => {
    const { deps, calls } = fakes();

    const result = await importPickedPhoto({ ...deps, picker: { pickPhoto: async () => null } });

    expect(result).toEqual({ outcome: "cancelled" });
    expect(calls).toEqual([]);
  });

  test("adds the picked photo to the batch and gives the batch", async () => {
    const { deps } = fakes();

    const result = await importPickedPhoto({
      ...deps,
      picker: { pickPhoto: async () => "photo-0.jpg" },
    });

    expect(result).toEqual({ outcome: "added", batch: firstBatch });
  });

  test("tells the caller after the pick and before the import", async () => {
    const { deps, calls } = fakes();
    const picker = {
      pickPhoto: async () => {
        calls.push("pick");
        return "photo-0.jpg";
      },
    };

    await importPickedPhoto({ ...deps, picker }, () => calls.push("picked"));

    expect(calls.slice(0, 3)).toEqual(["pick", "picked", "process photo-0.jpg null id2-page.jpg"]);
  });

  test("does not tell the caller when the person cancels", async () => {
    const { deps } = fakes();
    let picked = false;

    await importPickedPhoto({ ...deps, picker: { pickPhoto: async () => null } }, () => {
      picked = true;
    });

    expect(picked).toBe(false);
  });

  test("gives the reason when the import fails", async () => {
    const { deps, failAt } = fakes();
    failAt.add("create draft");

    const result = await importPickedPhoto({
      ...deps,
      picker: { pickPhoto: async () => "photo-0.jpg" },
    });

    expect(result).toEqual({
      outcome: "failed",
      reason: "other",
      message: "The step create draft failed.",
    });
  });

  test("gives a failure when the picker fails", async () => {
    const { deps } = fakes();

    const result = await importPickedPhoto({
      ...deps,
      picker: {
        pickPhoto: async () => {
          throw new Error("The picker failed.");
        },
      },
    });

    expect(result).toEqual({ outcome: "failed", reason: "other", message: "The picker failed." });
  });
});

/** A fake camera that gives the photo `photo-0.jpg` of the work folder, or fails. */
const removeCameraFilesFails = async () => {
  throw new Error("The clean-up failed.");
};

/** The deps of `importCameraPhoto`: the camera and the clean-up of its temporary files. */
function withCamera(deps: ImportPhotoDeps, calls: string[], fails = false) {
  return {
    ...deps,
    camera: {
      takePhoto: async () => {
        calls.push("take");
        if (fails) throw new Error("The camera failed.");
        return "photo-0.jpg";
      },
    },
    removeCameraFiles: async () => {
      calls.push("remove camera files");
    },
  };
}

describe("importCameraPhoto", () => {
  test("records the camera as the source of the page", async () => {
    const { deps, calls, created } = fakes();

    const result = await importCameraPhoto(withCamera(deps, calls));

    expect(result).toEqual({ outcome: "added", batch: firstBatch });
    expect(created[0]?.[2]).toBe("camera");
  });

  test("makes the page from the photo of the camera, in the same steps as an import", async () => {
    const { deps, calls } = fakes();

    await importCameraPhoto(withCamera(deps, calls));

    expect(calls).toEqual([
      "take",
      "process photo-0.jpg null id2-page.jpg",
      "resize id2-page.jpg id2-thumbnail.jpg 400",
      "write page-id3",
      "write original-id4",
      "write page-id3.thumbnail",
      "create draft",
    ]);
  });

  test("tells the caller after the photo and before the page", async () => {
    const { deps, calls } = fakes();

    await importCameraPhoto(withCamera(deps, calls), () => calls.push("taken"));

    expect(calls.slice(0, 3)).toEqual(["take", "taken", "process photo-0.jpg null id2-page.jpg"]);
  });

  test("gives the camera failure and makes no page when the camera fails", async () => {
    const { deps, calls, stored, created } = fakes();
    let taken = false;

    const result = await importCameraPhoto(withCamera(deps, calls, true), () => {
      taken = true;
    });

    expect(result).toEqual({ outcome: "failed", reason: "camera", message: "The camera failed." });
    expect(taken).toBe(false);
    // Android: the camera can write the photo file and then fail. The clean-up removes it.
    expect(calls).toEqual(["take", "remove camera files"]);
    expect([...stored.keys()]).toEqual([]);
    expect(created).toEqual([]);
  });

  for (const step of ["process", "resize", "write original-id4", "create draft"]) {
    test(`removes the photo and the page files of this call when the step ${step} fails`, async () => {
      const { deps, calls, work, stored, failAt } = fakes();
      failAt.add(step);

      const result = await importCameraPhoto(withCamera(deps, calls));

      expect(result).toMatchObject({ outcome: "failed", reason: "other" });
      expect([...work.keys()]).toEqual(["photo-1.jpg"]);
      expect([...stored.keys()]).toEqual([]);
      expect(calls.at(-1)).toBe("remove camera files");
    });
  }

  test("gives the camera failure when the clean-up of the camera files also fails", async () => {
    const { deps, calls } = fakes();

    const result = await importCameraPhoto({
      ...withCamera(deps, calls, true),
      removeCameraFiles: removeCameraFilesFails,
    });

    expect(result).toEqual({ outcome: "failed", reason: "camera", message: "The camera failed." });
  });
});

function selection(names: string[]) {
  const { deps, work, failAt, calls, stored, draft } = fakes();
  work.clear();
  const draws: string[] = [];
  const documents = {
    pdfInfo: async (path: string) => ({
      pageCount: Number(nameOf(path).split("-")[1]),
      isLocked: path.includes("locked"),
    }),
    renderPdfPage: async (path: string, index: number, out: string) => {
      const label = nameOf(path) + ":" + index;
      draws.push(label);
      work.set(nameOf(out), bytesOf(label));
      if (path.includes("broken") && index === 1) throw new ImportFileError("unsupported");
      if (path.includes("stop")) stop = true;
      return { width: 4032, height: 3024 };
    },
    convertToJpeg: async (path: string, out: string) => {
      work.set(nameOf(out), bytesOf("converted " + nameOf(path)));
      return { width: 4032, height: 3024 };
    },
  };
  const header = async (name: string) => {
    if (!work.has(name)) throw new Error("No copy.");
    if (name.startsWith("pdf")) return bytesOf("%PDF-");
    if (name === "heif") return bytesOf("\0\0\0\x10ftypheic0000");
    if (name === "unknown") return bytesOf("data");
    return Uint8Array.of(255, 216, 255);
  };
  const started: string[] = [];
  const progress: string[] = [];
  const batches: Batch[] = [];
  const remaining = new Set(names);
  let stop = false;
  const process = deps.pipeline.process;
  deps.pipeline.process = async (path, ...args) => {
    started.push(nameOf(path));
    if (nameOf(path) === "stop") stop = true;
    if (path.includes("bad")) throw new Error("Cannot decode the file.");
    if (path.includes("large")) throw new Error("The photo is too large to open.");
    return { ...(await process(path, ...args)), glare: nameOf(path).endsWith(".jpg") };
  };
  const picker = {
    pick: async (multiple: boolean) =>
      (multiple ? names : names.slice(0, 1)).map((name) => ({
        pickPhoto: async () => {
          remaining.delete(name);
          work.set(name, bytesOf(name));
          return name;
        },
      })),
    clear: async () => remaining.clear(),
  };
  const run = (retakeOf?: string) =>
    importImages(
      picker,
      { ...deps, documents, header },
      {
        progress: (page, total) => progress.push(`${page}/${total}`),
        stopped: () => stop,
        added: (batch) => batches.push(batch),
      },
      retakeOf,
    );
  return {
    run,
    draws,
    calls,
    stored,
    draft,
    started,
    progress,
    batches,
    failAt,
    deps,
    picker,
    work,
    remaining,
  };
}

describe("image import", () => {
  test("adds each page in order and gives the first new page for review", async () => {
    const job = selection(["c", "b", "a"]);
    const result = await job.run();
    expect(job.started).toEqual(["c", "b", "a"]);
    expect(job.progress).toEqual(["1/3", "2/3", "3/3"]);
    expect(job.batches.map((batch) => batch.pages.length)).toEqual([1, 2, 3]);
    expect(result).toMatchObject({
      outcome: "summary",
      text: "3 pages imported.",
      review: { pageId: firstBatch.pages[0]?.id, imported: 3, skipped: 0, stopped: 0 },
    });
    expect(job.work.size).toBe(0);
  });

  test("accepts 100 pages but refuses 140 before the first page", async () => {
    const names = Array.from({ length: 140 }, (_, i) => String(i));
    const job = selection(names);
    expect(await job.run()).toMatchObject({
      outcome: "summary",
      text: "These files have 140 pages. Import up to 100 pages at a time.",
    });
    expect(job.started).toEqual([]);
    expect(job.remaining.size).toBe(0);
    expect(await selection(names.slice(0, 100)).run()).toMatchObject({
      text: "100 pages imported.",
    });
  });

  test("stops after the current page and removes all copies", async () => {
    const job = selection(["a", "stop", "b"]);
    expect(await job.run()).toMatchObject({ text: "Import stopped. 2 pages imported." });
    expect(job.started).toEqual(["a", "stop"]);
    expect((await job.deps.drafts.findDraft())?.pages).toHaveLength(2);
    expect(job.remaining.size + job.work.size).toBe(0);
  });

  test("skips a damaged or large file and continues with the next file", async () => {
    const job = selection(["bad", "large", "a"]);
    expect(await job.run()).toMatchObject({
      text: "1 page imported. The app could not open 2 files.",
    });
    expect(job.remaining.size + job.work.size).toBe(0);
    expect(await selection(["a", "bad", "b"]).run()).toMatchObject({
      text: "2 pages imported. The app could not open 1 file.",
    });
  });

  test("keeps the single photo result and its specific error", async () => {
    expect(await selection(["one"]).run()).toEqual({ outcome: "added", batch: firstBatch });
    expect(await selection(["large"]).run()).toMatchObject({
      outcome: "failed",
      reason: "too-large",
    });
  });

  test("selects only one image for a retake and replaces the page", async () => {
    const job = selection(["a", "b"]);
    await job.run();
    const id = job.batches[0]?.pages[0]?.id;
    expect(await job.run(id)).toMatchObject({ outcome: "added" });
    expect(job.started).toEqual(["a", "b", "a"]);
    expect((await job.deps.drafts.findDraft())?.pages.map((page) => page.id)).toEqual(
      job.batches[1]?.pages.map((page) => page.id),
    );
  });

  test("stops on a database error and deletes the copies but not the first page", async () => {
    const job = selection(["a", "b", "c"]);
    job.failAt.add("add page");
    expect(await job.run()).toMatchObject({ outcome: "failed", reason: "other" });
    expect(job.started).toEqual(["a", "b"]);
    expect((await job.deps.drafts.findDraft())?.pages).toHaveLength(1);
    expect(job.remaining.size + job.work.size).toBe(0);
  });

  test("clears the picker after a failure or a cancel and tells them apart", async () => {
    const job = selection(["left"]);
    job.picker.pick = async () => {
      throw new Error("No picker");
    };
    expect(await job.run()).toMatchObject({ outcome: "failed", message: "No picker" });
    expect(job.remaining.size).toBe(0);
    job.remaining.add("left");
    job.picker.pick = async () => [];
    expect(await job.run()).toEqual({ outcome: "cancelled" });
    expect(job.remaining.size).toBe(0);
  });
});

describe("document import", () => {
  test("count all pages before the first write and delete all copies above the limit", async () => {
    const job = selection(["pdf-90", "a", "pdf-20", "pdf-5-locked"]);
    expect(await job.run()).toEqual({
      outcome: "summary",
      text: "These files have 111 pages. Import up to 100 pages at a time.",
    });
    expect(job.calls).toEqual([]);
    expect(job.draws).toEqual([]);
    expect(job.work.size).toBe(0);
  });

  test("keep the file and page order and convert HEIF before the photo check", async () => {
    const job = selection(["a", "pdf-2", "heif", "pdf-1"]);
    expect(await job.run()).toMatchObject({ text: "5 pages imported." });
    expect(job.progress).toEqual(["1/5", "2/5", "3/5", "4/5", "5/5"]);
    const pages = job.draft()?.pages;
    expect(pages?.map((p) => textOf(job.stored.get(p.originalFile ?? "")))).toEqual([
      "a",
      "pdf-2:0",
      "pdf-2:1",
      "converted heif",
      "pdf-1:0",
    ]);
    expect(pages?.[3]).toMatchObject({ filter: "auto", quality: "glare", cropQuad: outline });
    expect(job.work.size).toBe(0);
  });

  test("use the full PDF page without detection or a quality check and start the review there", async () => {
    const job = selection(["pdf-1"]);
    const result = await job.run();
    const page = job.draft()?.pages[0];
    expect(result).toMatchObject({
      outcome: "summary",
      text: "1 page imported.",
      review: { pageId: page?.id },
    });
    expect(page).toMatchObject({ ...PDF_PAGE_SETTINGS, source: "import", cropQuad: fullFrame });
    expect(page?.quality).toBeUndefined();
    expect(page?.noOutlineFound).toBeUndefined();
    expect(job.started).toEqual([]);
    expect(job.calls[0]).toContain(JSON.stringify(fullFrame));
    expect(job.stored.size).toBe(3);
    expect(job.work.size).toBe(0);
  });

  test("give the password message only for a single PDF", async () => {
    const one = selection(["pdf-2-locked"]);
    expect(await one.run()).toEqual({
      outcome: "summary",
      text: "This PDF has a password. The app cannot open it.",
    });
    expect(one.work.size).toBe(0);
    const many = selection(["pdf-2-locked", "a", "unknown"]);
    expect(await many.run()).toMatchObject({
      text: "1 page imported. The app could not open 2 files.",
    });
    expect(many.progress).toEqual(["1/1"]);
    expect(many.work.size).toBe(0);
  });

  test("keep earlier pages and skip the rest of a damaged PDF", async () => {
    const job = selection(["pdf-4-broken", "a"]);
    expect(await job.run()).toMatchObject({
      text: "2 pages imported. The app could not open 1 file.",
    });
    expect(job.draws).toEqual(["pdf-4-broken:0", "pdf-4-broken:1"]);
    expect(job.progress).toEqual(["1/5", "2/5", "5/5"]);
    expect(job.work.size).toBe(0);
  });

  test("stop after a page inside a PDF", async () => {
    const job = selection(["pdf-3-stop", "heif"]);
    expect(await job.run()).toMatchObject({ text: "Import stopped. 1 page imported." });
    expect(job.draws).toEqual(["pdf-3-stop:0"]);
    expect(job.work.size).toBe(0);
  });

  test("refuse a PDF for a retake", async () => {
    const job = selection(["pdf-1"]);
    expect(await job.run("id")).toMatchObject({ outcome: "failed", reason: "unsupported" });
    expect(job.draws).toEqual([]);
    expect(job.work.size).toBe(0);
  });
});
