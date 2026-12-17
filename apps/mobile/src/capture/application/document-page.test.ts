import { expect, test } from "bun:test";

import type { ImagePipeline, Quad } from "@/imaging/application/ports";
import type { Page } from "@/library/domain/page";

import { fullQuad } from "./crop-page";
import {
  cropDocumentPage,
  documentPageWithOriginal,
  openDocumentCrop,
  openDocumentFilterPreview,
  filterDocument,
} from "./document-page";
import { closeFilterPreview } from "./filter-preview";

const size = { width: 800, height: 600 };
const photo = fullQuad(size);
const crop = { ...photo, topLeft: { x: 30, y: 20 } };
const turned = {
  topLeft: photo.bottomLeft,
  topRight: photo.topLeft,
  bottomRight: photo.topRight,
  bottomLeft: photo.bottomRight,
};
const page: Page = {
  ...size,
  id: "p1",
  imageFile: "old",
  originalFile: "photo",
  cropQuad: photo,
  noOutlineFound: true,
  rotation: 90,
  filter: "colour",
  filterIntensity: 0.4,
  removeShadows: false,
};

const shadow = { pageId: "p1", removeShadows: false };
const failure = (job: Promise<unknown>) => job.then(() => "no error", String);

function fakes(pages = [page]) {
  const plain = new Map<string, Uint8Array>();
  const files = new Set<string>(["old", "old.thumbnail"]);
  const reads: string[] = [];
  const corners: (Quad | null)[] = [];
  const filters: [string, number][] = [];
  const bytes = new Uint8Array([42]);
  let id = 0;
  const pipeline: Pick<ImagePipeline, "prepareCrop" | "preparePreview" | "process" | "resize"> = {
    prepareCrop: async (input, display) => {
      expect(plain.get(input)).toEqual(bytes);
      plain.set(display, bytes);
      return {
        sourceWidth: 800,
        sourceHeight: 600,
        displayWidth: 800,
        displayHeight: 600,
        segments: [],
        outline: null,
      };
    },
    preparePreview: async (input, quad, output) => {
      expect(plain.get(input)).toEqual(bytes);
      corners.push(quad);
      plain.set(output, bytes);
      return { ...size, decodeMs: 1, perspectiveMs: 1, encodeMs: 1 };
    },
    process: async (input, quad, output, filter, intensity) => {
      expect(plain.get(input)).toEqual(bytes);
      corners.push(quad);
      filters.push([filter, intensity]);
      plain.set(output, bytes);
      return {
        width: 600,
        height: 800,
        sourceWidth: 800,
        sourceHeight: 600,
        workingWidth: 800,
        workingHeight: 600,
        decodeMs: 1,
        perspectiveMs: 1,
        filterMs: 1,
        enhanceMs: 1,
        encodeMs: 1,
        autoChoice: filter,
        blurry: false,
        glare: false,
        detect: null,
      };
    },
    resize: async (_, output) => {
      plain.set(output, bytes);
      return { width: 300, height: 400, totalMs: 1 };
    },
  };
  const deps = {
    pipeline,
    documents: {
      pagesOf: async (documentId: string) => (documentId === "doc" ? pages : []),
      replaceDocumentPage: async (documentId: string, next: Page) => {
        const index = pages.findIndex((p) => p.id === next.id);
        const old = pages[index];
        if (documentId !== "doc" || !old) throw new Error("No such page.");
        pages[index] = next;
        return old;
      },
    },
    workFiles: {
      path: (name: string) => name,
      read: async (name: string) => {
        const data = plain.get(name);
        if (!data) throw new Error("No such file.");
        return data;
      },
      write: async (name: string, data: Uint8Array) => {
        plain.set(name, data);
      },
      remove: async (name: string) => {
        plain.delete(name);
      },
    },
    pageFiles: {
      read: async (name: string) => {
        reads.push(name);
        return bytes;
      },
      write: async (name: string) => {
        files.add(name);
      },
      remove: async (name: string) => {
        files.delete(name);
      },
    },
    newId: () => String(++id),
    toDataUri: (data: Uint8Array) => `data:${data[0]}`,
  };
  return { deps, plain, pages, files, reads, corners, filters };
}

test("a document filter changes the photo but does not read or change the PDF page", async () => {
  const pdf: Page = { ...page, id: "pdf", isPdf: true, originalFile: null, filter: "original" };
  const { deps, pages, filters } = fakes([pdf, page]);
  await filterDocument(deps, "doc", "greyscale", 0.7, shadow);
  expect(filters).toEqual([["greyscale", 0.7]]);
  expect(pages[0]).toEqual(pdf);
});

test("the PDF filter panel has a message but no settings or preview", async () => {
  const { deps, reads } = fakes([{ ...page, isPdf: true }]);
  expect(await openDocumentFilterPreview(deps, "doc", "p1")).toEqual({
    message: "PDF pages keep their look.",
    settings: null,
    picture: null,
  });
  expect(reads).toEqual([]);
});

test("a new crop of a saved PDF page uses Original at full intensity", async () => {
  const { deps, pages, filters } = fakes([{ ...page, isPdf: true, removeShadows: true }]);
  await cropDocumentPage(deps, "doc", "p1", crop, size);
  expect(filters).toEqual([]);
  expect(pages[0]).toMatchObject({
    isPdf: true,
    cropQuad: crop,
    filter: "original",
    filterIntensity: 1,
    removeShadows: false,
  });
});

test("refuses a draft page, a missing page and a page with no original photo", async () => {
  const { deps, reads } = fakes([{ ...page, originalFile: null }]);
  expect(await failure(openDocumentCrop(deps, "draft", "p1"))).toContain(
    "not in the document draft",
  );
  expect(await failure(documentPageWithOriginal(deps.documents, "doc", "p2"))).toContain(
    "not in the document doc",
  );
  expect(await failure(openDocumentCrop(deps, "doc", "p1"))).toContain("has no original photo");
  expect(await failure(openDocumentFilterPreview(deps, "doc", "p1"))).toContain(
    "has no original photo",
  );
  expect(await failure(filterDocument(deps, "doc", "auto", 1, shadow))).toContain(
    "has no original photo",
  );
  expect(reads).toEqual([]);
});

test("crops the original with the stored turn and filter and clears the outline mark", async () => {
  const { deps, reads, plain, pages, files, corners, filters } = fakes();
  await cropDocumentPage(deps, "doc", "p1", crop, size);
  expect(reads).toEqual(["photo"]);
  expect(corners).toEqual([{ ...turned, topRight: crop.topLeft }]);
  expect(filters).toEqual([["colour", 0.4]]);
  expect(pages[0]).toMatchObject({
    cropQuad: crop,
    rotation: 90,
    originalFile: "photo",
    width: 600,
    height: 800,
  });
  expect(pages[0]?.noOutlineFound).toBeUndefined();
  const imageFile = pages[0]?.imageFile ?? "";
  expect(imageFile).not.toBe("old");
  expect(files).toEqual(new Set([imageFile, `${imageFile}.thumbnail`]));
  expect(plain.size).toBe(0);
});

test("refuses a bad crop before file work and removes new files if the write fails", async () => {
  const { deps, reads, plain, files } = fakes();
  expect(
    await failure(cropDocumentPage(deps, "doc", "p1", crop, { width: 1, height: 1 })),
  ).toContain("not valid");
  expect(reads).toEqual([]);
  deps.documents.replaceDocumentPage = async () => {
    throw new Error("Write failed.");
  };
  expect(await failure(cropDocumentPage(deps, "doc", "p1", crop, size))).toContain("Write failed");
  expect(files).toEqual(new Set(["old", "old.thumbnail"]));
  expect(plain.size).toBe(0);
});

test("uses the turned crop for the preview and keeps only its base until close", async () => {
  const { deps, reads, plain, corners } = fakes();
  const handle = await openDocumentFilterPreview(deps, "doc", "p1");
  if ("message" in handle) throw new Error(handle.message);
  expect(handle).toMatchObject({
    documentId: "doc",
    pageId: "p1",
    filter: "colour",
    filterIntensity: 0.4,
  });
  expect(reads).toEqual(["photo"]);
  expect(corners).toEqual([turned]);
  expect([...plain.keys()]).toEqual([handle.baseName]);
  await closeFilterPreview(deps, handle);
  deps.pipeline.preparePreview = async (_, _quad, output) => {
    plain.set(output, new Uint8Array());
    throw new Error("No preview.");
  };
  expect(await failure(openDocumentFilterPreview(deps, "doc", "p1"))).toContain("No preview");
  expect(plain.size).toBe(0);
});

test("checks the filter and intensity before it reads the document", async () => {
  const { deps } = fakes();
  deps.documents.pagesOf = async () => {
    throw new Error("Unexpected read.");
  };
  expect(await failure(filterDocument(deps, "doc", "auto", NaN, shadow))).toContain("intensity");
  // @ts-expect-error An untyped caller can give an unknown filter.
  expect(await failure(filterDocument(deps, "doc", "other", 1, shadow))).toContain(
    "not a valid filter",
  );
});

test("filters in order, skips an unchanged page and stops at the first failure", async () => {
  const { deps, pages, reads, corners, filters, plain } = fakes([
    page,
    { ...page, id: "p2", filter: "whiteboard" },
    { ...page, id: "p3", originalFile: "third" },
    { ...page, id: "p4", originalFile: "fourth" },
  ]);
  const write = deps.documents.replaceDocumentPage;
  deps.documents.replaceDocumentPage = async (id, next) => {
    if (next.id === "p3") throw new Error("Write failed.");
    return write(id, next);
  };
  expect(await failure(filterDocument(deps, "doc", "whiteboard", 0.4, shadow))).toContain(
    "Write failed",
  );
  expect(reads).toEqual(["photo", "third"]);
  expect(corners).toEqual([turned, turned]);
  expect(filters).toEqual([
    ["whiteboard", 0.4],
    ["whiteboard", 0.4],
  ]);
  expect(pages.map((p) => p.filter)).toEqual(["whiteboard", "whiteboard", "colour", "colour"]);
  expect(plain.size).toBe(0);
});

test("refuses a draft before it opens a preview or filters pages", async () => {
  const { deps, reads } = fakes();
  expect(await failure(openDocumentFilterPreview(deps, "draft", "p1"))).toContain(
    "not in the document",
  );
  expect(await failure(filterDocument(deps, "draft", "auto", 1, shadow))).toContain(
    "no saved pages",
  );
  expect(reads).toEqual([]);
});

test("opens the stored crop and turn and removes both plain files", async () => {
  const { deps, reads, plain } = fakes();
  expect(await openDocumentCrop(deps, "doc", "p1")).toMatchObject({
    pictureUri: "data:42",
    source: size,
    quad: photo,
    rotation: 90,
    noOutlineFound: true,
  });
  expect(reads).toEqual(["photo"]);
  expect(plain.size).toBe(0);
  deps.toDataUri = () => {
    throw new Error("No display copy.");
  };
  expect(await failure(openDocumentCrop(deps, "doc", "p1"))).toContain("No display copy");
  expect(plain.size).toBe(0);
});
