import { describe, expect, test } from "bun:test";

import type { Quad } from "@/imaging/application/ports";
import type { DocumentEvent } from "@/library/domain/document-event";

import {
  importCameraPhoto,
  importErrorReason,
  importPhoto,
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
  const work = new Map<string, Uint8Array>([["photo-0.jpg", bytesOf("photo")]]);
  const stored = new Map<string, Uint8Array>();
  const created: unknown[][] = [];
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
    documents: {
      create: async (...args) => {
        calls.push("create");
        fail("create");
        created.push(args);
      },
      pagesOf: async () => [],
    },
    newId: () => `id${++ids}`,
    // Each reading of the clock is one minute after the reading before it.
    now: () => new Date((clock += 60_000) - 60_000),
    utcOffsetAt: () => 60,
  };

  return { deps, calls, work, stored, created, failAt };
}

const fullFrame: Quad = {
  topLeft: { x: 0, y: 0 },
  topRight: { x: 4032, y: 0 },
  bottomRight: { x: 4032, y: 3024 },
  bottomLeft: { x: 0, y: 3024 },
};

const at = (minute: number) => new Date(Date.UTC(2026, 11, 9, 13, minute));

describe("importPhoto", () => {
  test("makes the page in one pipeline call that finds the outline, then the thumbnail, stores the files, then writes the rows", async () => {
    const { deps, calls } = fakes();

    await importPhoto(deps, "photo-0.jpg", "import");

    // id1 is the document, id2 the page, id3 the work files, id4 and id5 the page files. The
    // photo is decoded one time: the call with no corners finds the outline and makes the page.
    expect(calls).toEqual([
      "process photo-0.jpg null id3-page.jpg",
      "resize id3-page.jpg id3-thumbnail.jpg 400",
      "write page-id4",
      "write original-id5",
      "write page-id4.thumbnail",
      "create",
    ]);
  });

  test("stores the page, the original photo and the thumbnail, each encrypted by the page files", async () => {
    const { deps, stored } = fakes();

    await importPhoto(deps, "photo-0.jpg", "import");

    expect([...stored].map(([name, bytes]) => [name, textOf(bytes)])).toEqual([
      ["page-id4", "page"],
      ["original-id5", "photo"],
      ["page-id4.thumbnail", "thumbnail"],
    ]);
  });

  test("writes the document, its page and its first events in one call", async () => {
    const { deps, created } = fakes();

    const documentId = await importPhoto(deps, "photo-0.jpg", "import");

    expect(documentId).toBe("id1");
    const events: DocumentEvent[] = [
      { kind: "captured", documentId: "id1", occurredAt: at(2), pageCount: 1, source: "import" },
      // No text recognition ran, thus the event has no word count.
      { kind: "processed", documentId: "id1", occurredAt: at(3), shadowsRemoved: false },
      { kind: "encrypted", documentId: "id1", occurredAt: at(4) },
    ];
    expect(created).toEqual([
      [
        { id: "id1", title: "Scan 9 Dec 2026, 14:02", docType: "other", createdAt: at(2) },
        [
          {
            id: "id2",
            imageFile: "page-id4",
            originalFile: "original-id5",
            filter: "auto",
            filterIntensity: 1,
            removeShadows: false,
            cropQuad: outline,
            rotation: 0,
            width: 2480,
            height: 3508,
          },
        ],
        events,
      ],
    ]);
  });

  test("keeps the full photo and records it when the detector finds no outline", async () => {
    const { deps, calls, created } = fakes(null);

    await importPhoto(deps, "photo-0.jpg", "import");

    expect(calls[0]).toBe("process photo-0.jpg null id3-page.jpg");
    const [, pages, events] = created[0] ?? [];
    expect(pages).toEqual([expect.objectContaining({ cropQuad: fullFrame, noOutlineFound: true })]);
    // The page is cleaned but not cropped: the processed event does not say more than that.
    expect(events).toContainEqual({
      kind: "processed",
      documentId: "id1",
      occurredAt: at(3),
      shadowsRemoved: false,
    });
  });

  test("leaves no plain file in the work folder", async () => {
    const { deps, work } = fakes();

    await importPhoto(deps, "photo-0.jpg", "import");

    expect([...work.keys()]).toEqual([]);
  });

  for (const step of ["process", "resize"]) {
    test(`stores nothing and removes the plain files when the pipeline step ${step} fails`, async () => {
      const { deps, calls, work, stored, created, failAt } = fakes();
      failAt.add(step);

      expect(await failure(importPhoto(deps, "photo-0.jpg", "import"))).toBe(
        `Error: The step ${step} failed.`,
      );

      expect(calls.filter((call) => call.startsWith("write"))).toEqual([]);
      expect([...stored.keys()]).toEqual([]);
      expect(created).toEqual([]);
      expect([...work.keys()]).toEqual([]);
    });
  }

  test("removes the page files of this call when a page file write fails", async () => {
    const { deps, calls, work, stored, created, failAt } = fakes();
    failAt.add("write page-id4.thumbnail");

    expect(await failure(importPhoto(deps, "photo-0.jpg", "import"))).toBe(
      `Error: The step write page-id4.thumbnail failed.`,
    );

    expect(calls.slice(-2)).toEqual(["remove page-id4", "remove original-id5"]);
    expect([...stored.keys()]).toEqual([]);
    expect(created).toEqual([]);
    expect([...work.keys()]).toEqual([]);
  });

  test("removes the page files of this call when the database write fails", async () => {
    const { deps, calls, work, stored, failAt } = fakes();
    failAt.add("create");

    expect(await failure(importPhoto(deps, "photo-0.jpg", "import"))).toBe(
      `Error: The step create failed.`,
    );

    expect(calls.slice(-3)).toEqual([
      "remove page-id4",
      "remove original-id5",
      "remove page-id4.thumbnail",
    ]);
    expect([...stored.keys()]).toEqual([]);
    expect([...work.keys()]).toEqual([]);
  });

  test("reports the first error when a clean-up step also fails", async () => {
    const { deps, failAt } = fakes();
    failAt.add("create");
    deps.pageFiles.remove = async () => {
      throw new Error("The remove failed.");
    };
    deps.workFiles.remove = async () => {
      throw new Error("The remove failed.");
    };

    expect(await failure(importPhoto(deps, "photo-0.jpg", "import"))).toBe(
      `Error: The step create failed.`,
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
    expect(importErrorReason(new Error("The step create failed."))).toBe("other");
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

  test("imports the picked photo and gives the new document", async () => {
    const { deps } = fakes();

    const result = await importPickedPhoto({
      ...deps,
      picker: { pickPhoto: async () => "photo-0.jpg" },
    });

    expect(result).toEqual({ outcome: "imported", documentId: "id1" });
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

    expect(calls.slice(0, 3)).toEqual(["pick", "picked", "process photo-0.jpg null id3-page.jpg"]);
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
    failAt.add("create");

    const result = await importPickedPhoto({
      ...deps,
      picker: { pickPhoto: async () => "photo-0.jpg" },
    });

    expect(result).toEqual({
      outcome: "failed",
      reason: "other",
      message: "The step create failed.",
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

    expect(result).toEqual({ outcome: "imported", documentId: "id1" });
    const events = created[0]?.[2];
    expect(events).toEqual([
      { kind: "captured", documentId: "id1", occurredAt: at(2), pageCount: 1, source: "camera" },
      { kind: "processed", documentId: "id1", occurredAt: at(3), shadowsRemoved: false },
      { kind: "encrypted", documentId: "id1", occurredAt: at(4) },
    ]);
  });

  test("makes the page from the photo of the camera, in the same steps as an import", async () => {
    const { deps, calls } = fakes();

    await importCameraPhoto(withCamera(deps, calls));

    expect(calls).toEqual([
      "take",
      "process photo-0.jpg null id3-page.jpg",
      "resize id3-page.jpg id3-thumbnail.jpg 400",
      "write page-id4",
      "write original-id5",
      "write page-id4.thumbnail",
      "create",
    ]);
  });

  test("tells the caller after the photo and before the page", async () => {
    const { deps, calls } = fakes();

    await importCameraPhoto(withCamera(deps, calls), () => calls.push("taken"));

    expect(calls.slice(0, 3)).toEqual(["take", "taken", "process photo-0.jpg null id3-page.jpg"]);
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

  for (const step of ["process", "resize", "write original-id5", "create"]) {
    test(`removes the photo and the page files of this call when the step ${step} fails`, async () => {
      const { deps, calls, work, stored, failAt } = fakes();
      failAt.add(step);

      const result = await importCameraPhoto(withCamera(deps, calls));

      expect(result).toMatchObject({ outcome: "failed", reason: "other" });
      expect([...work.keys()]).toEqual([]);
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
