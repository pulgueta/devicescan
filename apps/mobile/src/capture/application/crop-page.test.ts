import { describe, expect, test } from "bun:test";

import type { CropAid, Quad } from "@/imaging/application/ports";
import type { Draft } from "@/library/application/ports";
import type { Page } from "@/library/domain/page";

import { rotatedQuad } from "../domain/page-rotation";
import { applyHasWork, cropBatchPage, openCrop } from "./crop-page";
import type { CropPageDeps } from "./crop-page";

const bytesOf = (text: string) => new TextEncoder().encode(text);
const textOf = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);
const nameOf = (path: string) => path.replace("/work/", "");
const failure = (promise: Promise<unknown>) => promise.then(() => "no error", String);

const source = { width: 4032, height: 3024 };

/** The full photo: the crop of a page with no outline that the detector found. */
const fullPhoto: Quad = {
  topLeft: { x: 0, y: 0 },
  topRight: { x: 4032, y: 0 },
  bottomRight: { x: 4032, y: 3024 },
  bottomLeft: { x: 0, y: 3024 },
};

/** The crop that the person set, in the first corner order. */
const newCrop: Quad = {
  topLeft: { x: 410, y: 160 },
  topRight: { x: 3620, y: 230 },
  bottomRight: { x: 3700, y: 2890 },
  bottomLeft: { x: 350, y: 2810 },
};

const aid: CropAid = {
  sourceWidth: 4032,
  sourceHeight: 3024,
  displayWidth: 2048,
  displayHeight: 1536,
  segments: [{ start: { x: 0, y: 100 }, end: { x: 4032, y: 120 } }],
  outline: newCrop,
};

function page(id: string, overrides: Partial<Page> = {}): Page {
  return {
    id,
    imageFile: `page-${id}`,
    originalFile: `original-${id}`,
    filter: "auto",
    filterIntensity: 1,
    removeShadows: false,
    cropQuad: fullPhoto,
    noOutlineFound: true,
    rotation: 0,
    width: 4032,
    height: 3024,
    ...overrides,
  };
}

/** Fakes of the ports, with a draft of the pages p1 and p2. `calls` has each step in its order. */
function fakes(pages: Page[] = [page("p1"), page("p2")]) {
  const calls: string[] = [];
  const filters: [string, number][] = [];
  const work = new Map<string, Uint8Array>();
  const stored = new Map<string, Uint8Array>(
    pages.flatMap((item) => [
      [item.imageFile, bytesOf("old page")],
      ...(item.originalFile ? [[item.originalFile, bytesOf("photo")] as const] : []),
      [`${item.imageFile}.thumbnail`, bytesOf("old thumbnail")],
    ]),
  );
  let draft: Draft | null = {
    id: "draft",
    createdAt: new Date(0),
    pages: pages.map((item) => ({ ...item, source: "camera" as const })),
  };
  const failAt = new Set<string>();
  let ids = 0;
  const fail = (step: string) => {
    if (failAt.has(step)) throw new Error(`The step ${step} failed.`);
  };

  const deps: CropPageDeps = {
    pipeline: {
      preparePreview: async (_input, quad, output) => {
        calls.push(`crop ${JSON.stringify(quad)}`);
        work.set(nameOf(output), bytesOf("page"));
        return { width: 3508, height: 2480, decodeMs: 1, perspectiveMs: 1, encodeMs: 1 };
      },
      process: async (input, quad, output, filter, intensity) => {
        filters.push([filter, intensity]);
        calls.push(`process ${nameOf(input)} ${JSON.stringify(quad)} ${nameOf(output)}`);
        fail("process");
        work.set(nameOf(output), bytesOf("cropped page"));
        return {
          decodeMs: 1,
          perspectiveMs: 1,
          enhanceMs: 1,
          filterMs: 1,
          autoChoice: filter === "auto" ? "colour" : filter,
          blurry: false,
          glare: false,
          encodeMs: 1,
          width: 3300,
          height: 2700,
          sourceWidth: 4032,
          sourceHeight: 3024,
          workingWidth: 4032,
          workingHeight: 3024,
          detect: null,
        };
      },
      resize: async (input, output, maxEdge) => {
        calls.push(`resize ${nameOf(input)} ${nameOf(output)} ${maxEdge}`);
        fail("resize");
        work.set(nameOf(output), bytesOf("cropped thumbnail"));
        return { width: 400, height: 327, totalMs: 1 };
      },
      prepareCrop: async (input, display, displayEdge) => {
        calls.push(`prepareCrop ${nameOf(input)} ${nameOf(display)} ${displayEdge}`);
        fail("prepareCrop");
        work.set(nameOf(display), bytesOf("display copy"));
        return aid;
      },
    },
    workFiles: {
      path: (name) => `/work/${name}`,
      read: async (name) => {
        const bytes = work.get(name);
        if (bytes === undefined) throw new Error(`No work file ${name}.`);
        return bytes;
      },
      write: async (name, bytes) => {
        calls.push(`write work ${name}`);
        fail("write work");
        work.set(name, bytes);
      },
      remove: async (name) => {
        work.delete(name);
      },
    },
    pageFiles: {
      read: async (name) => {
        calls.push(`read ${name}`);
        fail(`read ${name}`);
        const bytes = stored.get(name);
        if (bytes === undefined) throw new Error(`No page file ${name}.`);
        return bytes;
      },
      write: async (name, bytes) => {
        calls.push(`write ${name}`);
        fail(`write ${name}`);
        stored.set(name, bytes);
      },
      remove: async (name) => {
        calls.push(`remove ${name}`);
        stored.delete(name);
      },
    },
    drafts: {
      findDraft: async () => draft,
      replaceDraftPage: async (documentId, next, pageSource) => {
        calls.push(`replace ${next.id} in ${documentId}`);
        fail("replace");
        const old = draft?.id === documentId ? draft.pages.find((p) => p.id === next.id) : null;
        if (!draft || !old) throw new Error(`The page ${next.id} is not in the open batch.`);
        draft = {
          ...draft,
          pages: draft.pages.map((p) => (p.id === next.id ? { ...next, source: pageSource } : p)),
        };
        return { imageFile: old.imageFile, originalFile: old.originalFile };
      },
    },
    newId: () => `id${++ids}`,
    toDataUri: (bytes) => {
      fail("data uri");
      return `data:${textOf(bytes)}`;
    },
  };

  return { deps, calls, filters, work, stored, failAt, draft: () => draft };
}

describe("openCrop", () => {
  test("gives the display copy as a data URI, the crop aids and the stored crop of the page", async () => {
    const { deps, calls } = fakes([page("p1", { rotation: 90 })]);

    expect(await openCrop(deps, "draft", "p1")).toEqual({
      pictureUri: "data:display copy",
      source,
      segments: aid.segments,
      outline: newCrop,
      // The stored crop, not the outline: on iOS the page can come from another detector.
      quad: fullPhoto,
      rotation: 90,
      noOutlineFound: true,
    });
    expect(calls).toEqual([
      "read original-p1",
      "write work id1-original",
      "prepareCrop id1-original id1-display.jpg 2048",
    ]);
  });

  test("tells that a page has an outline", async () => {
    const { noOutlineFound: _none, ...withOutline } = page("p1", { cropQuad: newCrop });
    const { deps } = fakes([withOutline]);

    expect(await openCrop(deps, "draft", "p1")).toMatchObject({
      quad: newCrop,
      noOutlineFound: false,
    });
  });

  test("gives no outline when the outline is not a valid crop in the photo", async () => {
    const { deps } = fakes();
    // A bow tie: two corners change places, thus the shape is not convex.
    const crossed: Quad = {
      ...newCrop,
      topRight: newCrop.bottomRight,
      bottomRight: newCrop.topRight,
    };
    const prepare = deps.pipeline.prepareCrop;
    deps.pipeline.prepareCrop = async (...args) => ({
      ...(await prepare(...args)),
      outline: crossed,
    });

    expect((await openCrop(deps, "draft", "p1")).outline).toBeNull();
  });

  test("leaves no plain file in the work folder", async () => {
    const { deps, work } = fakes();

    await openCrop(deps, "draft", "p1");

    expect([...work.keys()]).toEqual([]);
  });

  for (const step of ["write work", "prepareCrop", "data uri"]) {
    test(`leaves no plain file in the work folder when the step ${step} fails`, async () => {
      const { deps, work, failAt } = fakes();
      failAt.add(step);

      expect(await failure(openCrop(deps, "draft", "p1"))).toBe(`Error: The step ${step} failed.`);
      expect([...work.keys()]).toEqual([]);
    });
  }

  test("refuses a page with no original photo, and does nothing", async () => {
    const { deps, calls } = fakes([page("p1", { originalFile: null })]);

    expect(await failure(openCrop(deps, "draft", "p1"))).toBe(
      "Error: The page p1 has no original photo. The app cannot make it again.",
    );
    expect(calls).toEqual([]);
  });

  test("refuses a page that is not in the open batch, and does nothing", async () => {
    const { deps, calls } = fakes();

    expect(await failure(openCrop(deps, "other", "p1"))).toBe(
      "Error: The page p1 is not in the open batch.",
    );
    expect(await failure(openCrop(deps, "draft", "unknown"))).toBe(
      "Error: The page unknown is not in the open batch.",
    );
    expect(calls).toEqual([]);
  });
});

describe("applyHasWork", () => {
  test("has work when the crop changed", () => {
    expect(applyHasWork({ isChanged: true, noOutlineFound: false })).toBe(true);
  });

  test("has work for a page with no outline, also with no change: the person sets the crop", () => {
    expect(applyHasWork({ isChanged: false, noOutlineFound: true })).toBe(true);
  });

  test("has no work when the crop did not change and the page has an outline", () => {
    expect(applyHasWork({ isChanged: false, noOutlineFound: false })).toBe(false);
  });
});

describe("cropBatchPage", () => {
  test("does not set a quality warning on a PDF page after a crop", async () => {
    const { deps, draft } = fakes([page("p1", { isPdf: true })]);
    const process = deps.pipeline.process;
    deps.pipeline.process = async (...args) => ({ ...(await process(...args)), glare: true });
    await cropBatchPage(deps, "draft", "p1", newCrop, source);
    expect(draft()?.pages[0]?.quality).toBeUndefined();
    expect(draft()?.pages[0]?.cropQuad).toEqual(newCrop);
  });

  for (const [before, glare, after] of [
    ["blur", true, "glare"],
    ["both", false, undefined],
    ["kept", true, "kept"],
  ] as const) {
    test(`changes quality from ${before} to ${after ?? "none"} after the crop`, async () => {
      const first = { ...page("p1"), quality: before };
      const { deps, draft } = fakes([first]);
      const process = deps.pipeline.process;
      deps.pipeline.process = async (...args) => ({ ...(await process(...args)), glare });

      await cropBatchPage(deps, "draft", "p1", newCrop, source);

      expect(draft()?.pages[0]?.quality).toBe(after);
      expect(draft()?.pages[0]).not.toHaveProperty("noOutlineFound");
    });
  }

  test("gives the pipeline the stored filter and intensity", async () => {
    const { deps, filters } = fakes([
      page("p1", { filter: "black-and-white", filterIntensity: 0.3 }),
    ]);

    await cropBatchPage(deps, "draft", "p1", newCrop, source);

    expect(filters).toEqual([["black-and-white", 0.3]]);
  });

  test("makes the page again from the original photo in the new crop, stores the new files, changes the row, then removes the old files", async () => {
    const { deps, calls } = fakes();

    await cropBatchPage(deps, "draft", "p1", newCrop, source);

    // id1 is the work files, id2 the new page files. The original photo keeps its file.
    expect(calls).toEqual([
      "read original-p1",
      "write work id1-original",
      `process id1-original ${JSON.stringify(newCrop)} id1-page.jpg`,
      "resize id1-page.jpg id1-thumbnail.jpg 400",
      "write page-id2",
      "write page-id2.thumbnail",
      "replace p1 in draft",
      "remove page-p1",
      "remove page-p1.thumbnail",
    ]);
  });

  test("stores the crop in the first corner order, keeps the rotation, and removes the record that no outline was found", async () => {
    const { deps, draft, stored } = fakes([page("p1", { rotation: 270 })]);

    await cropBatchPage(deps, "draft", "p1", newCrop, source);

    const { noOutlineFound: _removed, ...rest } = page("p1");
    expect(draft()?.pages[0]).toEqual({
      ...rest,
      imageFile: "page-id2",
      cropQuad: newCrop,
      rotation: 270,
      width: 3300,
      height: 2700,
      source: "camera",
    });
    expect(draft()?.pages[0]).not.toHaveProperty("noOutlineFound");
    expect(textOf(stored.get("page-id2"))).toBe("cropped page");
    expect(textOf(stored.get("page-id2.thumbnail"))).toBe("cropped thumbnail");
    expect(stored.has("original-p1")).toBe(true);
  });

  for (const rotation of [0, 90, 180, 270] as const) {
    test(`gives the pipeline the crop with the corners shifted by the turn ${rotation}`, async () => {
      const { deps, calls } = fakes([page("p1", { rotation })]);

      await cropBatchPage(deps, "draft", "p1", newCrop, source);

      expect(calls[2]).toBe(
        `process id1-original ${JSON.stringify(rotatedQuad(newCrop, rotation))} id1-page.jpg`,
      );
    });
  }

  test("leaves no plain file in the work folder", async () => {
    const { deps, work } = fakes();

    await cropBatchPage(deps, "draft", "p1", newCrop, source);

    expect([...work.keys()]).toEqual([]);
  });

  for (const step of ["read original-p1", "write work", "process", "resize"]) {
    test(`keeps the old page and its files, and stores nothing, when the step ${step} fails`, async () => {
      const { deps, calls, work, stored, failAt, draft } = fakes();
      const before = [...stored.keys()];
      failAt.add(step);

      expect(await failure(cropBatchPage(deps, "draft", "p1", newCrop, source))).toBe(
        `Error: The step ${step} failed.`,
      );

      expect(calls.filter((call) => call.startsWith("write page"))).toEqual([]);
      expect([...stored.keys()]).toEqual(before);
      expect(draft()?.pages[0]).toEqual({ ...page("p1"), source: "camera" });
      expect([...work.keys()]).toEqual([]);
    });
  }

  for (const step of ["write page-id2", "write page-id2.thumbnail", "replace"]) {
    test(`removes the new files and keeps the old page when the step ${step} fails`, async () => {
      const { deps, stored, failAt, draft, work } = fakes();
      const before = [...stored.keys()];
      failAt.add(step);

      expect(await failure(cropBatchPage(deps, "draft", "p1", newCrop, source))).toBe(
        `Error: The step ${step} failed.`,
      );

      expect([...stored.keys()]).toEqual(before);
      expect(draft()?.pages[0]).toEqual({ ...page("p1"), source: "camera" });
      expect([...work.keys()]).toEqual([]);
    });
  }

  test("refuses crop corners that are not valid in the photo, before any file work", async () => {
    const { deps, calls } = fakes();
    const crossed = { ...newCrop, topLeft: newCrop.bottomRight, bottomRight: newCrop.topLeft };
    const outside = { ...newCrop, topRight: { x: 4033, y: 230 } };
    const tooSmall = {
      topLeft: { x: 100, y: 100 },
      topRight: { x: 150, y: 100 },
      bottomRight: { x: 150, y: 150 },
      bottomLeft: { x: 100, y: 150 },
    };

    for (const quad of [crossed, outside, tooSmall]) {
      // oxlint-disable-next-line no-await-in-loop -- One case at a time.
      expect(await failure(cropBatchPage(deps, "draft", "p1", quad, source))).toBe(
        "Error: The crop corners are not valid in the photo.",
      );
    }
    expect(calls).toEqual([]);
  });

  test("refuses a page with no original photo, and does nothing", async () => {
    const { deps, calls } = fakes([page("p1", { originalFile: null })]);

    expect(await failure(cropBatchPage(deps, "draft", "p1", newCrop, source))).toBe(
      "Error: The page p1 has no original photo. The app cannot make it again.",
    );
    expect(calls).toEqual([]);
  });

  test("refuses a page that is not in the open batch, and does nothing", async () => {
    const { deps, calls } = fakes();

    expect(await failure(cropBatchPage(deps, "other", "p1", newCrop, source))).toBe(
      "Error: The page p1 is not in the open batch.",
    );
    expect(calls).toEqual([]);
  });
});
