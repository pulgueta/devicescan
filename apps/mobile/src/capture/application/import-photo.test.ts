import { describe, expect, test } from "bun:test";

import type { Quad } from "@/imaging/application/ports";
import type { Draft, NewDocument } from "@/library/application/ports";
import type { CaptureSource } from "@/library/domain/document-event";
import type { Page } from "@/library/domain/page";

import {
  addPageToBatch,
  importCameraPhoto,
  importErrorReason,
  importPickedPhoto,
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
      process: async (input, corners, output) => {
        calls.push(`process ${nameOf(input)} ${JSON.stringify(corners)} ${nameOf(output)}`);
        fail("process");
        work.set(nameOf(output), bytesOf("page"));
        return {
          decodeMs: 1,
          perspectiveMs: 1,
          enhanceMs: 1,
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
    },
    newId: () => `id${++ids}`,
    // Each reading of the clock is one minute after the reading before it.
    now: () => new Date((clock += 60_000) - 60_000),
    utcOffsetAt: () => 60,
  };

  return { deps, calls, work, stored, created, failAt, draft: () => draft };
}

const fullFrame: Quad = {
  topLeft: { x: 0, y: 0 },
  topRight: { x: 4032, y: 0 },
  bottomRight: { x: 4032, y: 3024 },
  bottomLeft: { x: 0, y: 3024 },
};

const at = (minute: number) => new Date(Date.UTC(2026, 11, 9, 13, minute));

/** The batch with one page, as the first page of a batch gives it. */
const firstBatch = {
  documentId: "id5",
  pages: [{ id: "id1", imageFile: "page-id3", thumbnailFile: "page-id3.thumbnail" }],
};

describe("addPageToBatch", () => {
  test("makes the page in one pipeline call that finds the outline, then the thumbnail, stores the files, then writes the row", async () => {
    const { deps, calls } = fakes();

    await addPageToBatch(deps, "photo-0.jpg", "import");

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
        { id: "id6", imageFile: "page-id8", thumbnailFile: "page-id8.thumbnail" },
      ],
    });
  });

  test("keeps the full photo and records it when the detector finds no outline", async () => {
    const { deps, calls, created } = fakes(null);

    await addPageToBatch(deps, "photo-0.jpg", "import");

    expect(calls[0]).toBe("process photo-0.jpg null id2-page.jpg");
    expect(created[0]?.[1]).toEqual(
      expect.objectContaining({ cropQuad: fullFrame, noOutlineFound: true }),
    );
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
