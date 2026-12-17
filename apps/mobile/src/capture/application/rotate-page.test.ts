import { describe, expect, test } from "bun:test";

import type { Quad } from "@/imaging/application/ports";
import type { Draft } from "@/library/application/ports";
import type { Page } from "@/library/domain/page";

import { rotateBatchPage } from "./rotate-page";
import type { RotatePageDeps } from "./rotate-page";

const bytesOf = (text: string) => new TextEncoder().encode(text);
const textOf = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);
const nameOf = (path: string) => path.replace("/work/", "");
const failure = (promise: Promise<unknown>) => promise.then(() => "no error", String);

/** The corners of the page in the photo, in their first order. */
const corners: Quad = {
  topLeft: { x: 410, y: 160 },
  topRight: { x: 3620, y: 230 },
  bottomRight: { x: 3700, y: 2890 },
  bottomLeft: { x: 350, y: 2810 },
};

function page(id: string, overrides: Partial<Page> = {}): Page {
  return {
    id,
    imageFile: `page-${id}`,
    originalFile: `original-${id}`,
    filter: "auto",
    filterIntensity: 1,
    removeShadows: false,
    cropQuad: corners,
    rotation: 0,
    width: 2480,
    height: 3508,
    ...overrides,
  };
}

/** Fakes of the ports, with a draft of the pages p1 and p2. `calls` has each step in its order. */
function fakes(pages: Page[] = [page("p1"), page("p2")]) {
  const calls: string[] = [];
  const filters: [string, number, boolean][] = [];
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

  const deps: RotatePageDeps = {
    pipeline: {
      preparePreview: async (_input, quad, output) => {
        calls.push(`crop ${JSON.stringify(quad)}`);
        work.set(nameOf(output), bytesOf("page"));
        return { width: 3508, height: 2480, decodeMs: 1, perspectiveMs: 1, encodeMs: 1 };
      },
      process: async (input, quad, output, filter, intensity, removeShadows) => {
        filters.push([filter, intensity, removeShadows]);
        calls.push(`process ${nameOf(input)} ${JSON.stringify(quad)} ${nameOf(output)}`);
        fail("process");
        work.set(nameOf(output), bytesOf("turned page"));
        return {
          decodeMs: 1,
          perspectiveMs: 1,
          enhanceMs: 1,
          filterMs: 1,
          autoChoice: filter === "auto" ? "colour" : filter,
          blurry: false,
          glare: false,
          encodeMs: 1,
          // A quarter turn exchanges the width and the height.
          width: 3508,
          height: 2480,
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
        work.set(nameOf(output), bytesOf("turned thumbnail"));
        return { width: 400, height: 283, totalMs: 1 };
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
      replaceDraftPage: async (documentId, next, source) => {
        calls.push(`replace ${next.id} in ${documentId}`);
        fail("replace");
        const old = draft?.id === documentId ? draft.pages.find((p) => p.id === next.id) : null;
        if (!draft || !old) throw new Error(`The page ${next.id} is not in the open batch.`);
        draft = {
          ...draft,
          pages: draft.pages.map((p) => (p.id === next.id ? { ...next, source } : p)),
        };
        return { imageFile: old.imageFile, originalFile: old.originalFile };
      },
    },
    newId: () => `id${++ids}`,
  };

  return { deps, calls, filters, work, stored, failAt, draft: () => draft };
}

describe("rotateBatchPage", () => {
  test("turns a PDF page with no filter or shadow removal", async () => {
    const { deps, draft, filters } = fakes([
      page("p1", { isPdf: true, filterIntensity: 0.3, removeShadows: true }),
    ]);
    await rotateBatchPage(deps, "draft", "p1");
    expect(filters).toEqual([]);
    expect(draft()?.pages[0]).toMatchObject({
      isPdf: true,
      rotation: 90,
      filter: "original",
      filterIntensity: 1,
      removeShadows: false,
    });
  });

  test("gives the pipeline the stored filter and intensity", async () => {
    const { deps, filters } = fakes([
      page("p1", { filter: "black-and-white", filterIntensity: 0.3 }),
    ]);

    await rotateBatchPage(deps, "draft", "p1");

    expect(filters).toEqual([["black-and-white", 0.3, false]]);
  });

  test("makes the page again from the original photo with the corners turned, stores the new files, changes the row, then removes the old files", async () => {
    const { deps, calls } = fakes();

    await rotateBatchPage(deps, "draft", "p1");

    // id1 is the work files, id2 the new page files. The original photo keeps its file.
    expect(calls).toEqual([
      "read original-p1",
      "write work id1-original",
      `process id1-original ${JSON.stringify({
        topLeft: corners.bottomLeft,
        topRight: corners.topLeft,
        bottomRight: corners.topRight,
        bottomLeft: corners.bottomRight,
      })} id1-page.jpg`,
      "resize id1-page.jpg id1-thumbnail.jpg 400",
      "write page-id2",
      "write page-id2.thumbnail",
      "replace p1 in draft",
      "remove page-p1",
      "remove page-p1.thumbnail",
    ]);
  });

  test("keeps the first corners and the original, and records the turn and the new size", async () => {
    const { deps, draft, stored } = fakes();

    await rotateBatchPage(deps, "draft", "p1");

    expect(draft()?.pages[0]).toEqual({
      ...page("p1"),
      imageFile: "page-id2",
      rotation: 90,
      width: 3508,
      height: 2480,
      source: "camera",
    });
    expect(textOf(stored.get("page-id2"))).toBe("turned page");
    expect(textOf(stored.get("page-id2.thumbnail"))).toBe("turned thumbnail");
    expect(stored.has("original-p1")).toBe(true);
  });

  test("turns from the turn that the page has: the corners shift by the new turn", async () => {
    const { deps, calls, draft } = fakes([page("p1", { rotation: 270 })]);

    await rotateBatchPage(deps, "draft", "p1");

    expect(calls[2]).toBe(`process id1-original ${JSON.stringify(corners)} id1-page.jpg`);
    expect(draft()?.pages[0]?.rotation).toBe(0);
  });

  test("keeps the record that no outline was found", async () => {
    const { deps, draft } = fakes([page("p1", { noOutlineFound: true })]);

    await rotateBatchPage(deps, "draft", "p1");

    expect(draft()?.pages[0]).toMatchObject({ noOutlineFound: true, rotation: 90 });
  });

  test("leaves no plain file in the work folder", async () => {
    const { deps, work } = fakes();

    await rotateBatchPage(deps, "draft", "p1");

    expect([...work.keys()]).toEqual([]);
  });

  for (const step of ["process", "resize", "write work", "read original-p1"]) {
    test(`keeps the old page and its files, and stores nothing, when the step ${step} fails`, async () => {
      const { deps, calls, work, stored, failAt, draft } = fakes();
      const before = [...stored.keys()];
      failAt.add(step);

      expect(await failure(rotateBatchPage(deps, "draft", "p1"))).toBe(
        `Error: The step ${step} failed.`,
      );

      expect(calls.filter((call) => call.startsWith("write page"))).toEqual([]);
      expect([...stored.keys()]).toEqual(before);
      expect(draft()?.pages[0]).toMatchObject({ imageFile: "page-p1", rotation: 0 });
      expect([...work.keys()]).toEqual([]);
    });
  }

  for (const step of ["write page-id2.thumbnail", "replace"]) {
    test(`removes the new files and keeps the old page when the step ${step} fails`, async () => {
      const { deps, stored, failAt, draft, work } = fakes();
      const before = [...stored.keys()];
      failAt.add(step);

      expect(await failure(rotateBatchPage(deps, "draft", "p1"))).toBe(
        `Error: The step ${step} failed.`,
      );

      expect([...stored.keys()]).toEqual(before);
      expect(draft()?.pages[0]).toMatchObject({ imageFile: "page-p1", rotation: 0 });
      expect([...work.keys()]).toEqual([]);
    });
  }

  test("refuses a page with no original photo, and does nothing", async () => {
    const { deps, calls } = fakes([page("p1", { originalFile: null })]);

    expect(await failure(rotateBatchPage(deps, "draft", "p1"))).toBe(
      "Error: The page p1 has no original photo. The app cannot make it again.",
    );
    expect(calls).toEqual([]);
  });

  test("refuses a page that is not in the open batch, and does nothing", async () => {
    const { deps, calls } = fakes();

    expect(await failure(rotateBatchPage(deps, "other", "p1"))).toBe(
      "Error: The page p1 is not in the open batch.",
    );
    expect(await failure(rotateBatchPage(deps, "draft", "unknown"))).toBe(
      "Error: The page unknown is not in the open batch.",
    );
    expect(calls).toEqual([]);
  });
});
