import { describe, expect, mock, setSystemTime, test } from "bun:test";

import { formatDayMonth, formatScanTitle, formatTime } from "./library/application/format";
import {
  sqliteDocumentEventLog,
  sqliteDocumentRepository,
} from "./library/infrastructure/sqlite-library";
import { bunSqlDatabase } from "./shared/test-support/bun-sql-database";

// The composition root imports native modules that do not load in Bun. These fakes replace them:
// an in-memory SQLite database (no SQLCipher), an in-memory file system, `node:crypto`, and fakes of
// the image pipeline and the photo picker.
// The app type check does not include the Node.js types. A specifier of type `string` keeps these
// modules out of the type check (as in shared/test-support/node-cipher-primitives.ts).
const NODE_CRYPTO: string = "node:crypto";
const NODE_BUFFER: string = "node:buffer";
const nodeCrypto: {
  randomBytes(count: number): Uint8Array;
  randomUUID(): string;
} = await import(NODE_CRYPTO);
const {
  Buffer,
}: { Buffer: { from(data: Uint8Array | string): { toString(encoding: "base64"): string } } } =
  await import(NODE_BUFFER);
const base64 = (data: Uint8Array | string) => Buffer.from(data).toString("base64");

const notInBun = () => {
  throw new Error("This native module is not available in Bun.");
};

// The files, by path. A path is the folder names and the file name, joined with "/".
const disk = new Map<string, Uint8Array>();
// The input bytes and settings of each call to the native `process`.
const nativeInputs: (Uint8Array | undefined)[] = [];
const nativeCorners: unknown[] = [];
const nativeFilters: [string, number, boolean][] = [];
const previewOutputs: string[] = [];
const previewEdges: number[] = [];
let previewFailure: "base" | "filter" | undefined;
const bytesOf = (text: string) => new TextEncoder().encode(text);
const jpeg = (text: string) => Uint8Array.of(255, 216, 255, ...bytesOf(text));
// A part is a string or a fake folder or file with a `uri`.
const pathOf = (parts: unknown[]) =>
  parts
    .map((part) =>
      typeof part === "object" && part !== null && "uri" in part && typeof part.uri === "string"
        ? part.uri
        : String(part),
    )
    .join("/");

const moves = { fail: false };

class FakeDirectory {
  static async pickDirectoryAsync(initial?: string) {
    if (initial === "missing") throw new Error("No picker");
    throw Object.assign(new Error("Cancel"), { code: initial });
  }
  readonly uri: string;
  constructor(...parts: unknown[]) {
    this.uri = pathOf(parts);
  }
  get exists() {
    return [...disk.keys()].some((path) => path.startsWith(`${this.uri}/`));
  }
  create() {}
  delete() {
    for (const path of disk.keys()) if (path.startsWith(`${this.uri}/`)) disk.delete(path);
  }
  get parentDirectory() {
    // The folders "cache" and "document" are in the folder "app".
    const end = this.uri.lastIndexOf("/");
    return new FakeDirectory(end === -1 ? "app" : this.uri.slice(0, end));
  }
  /** The files and the folders directly in the folder, as in expo-file-system. */
  list() {
    const names = new Set(
      [...disk.keys()]
        .filter((path) => path.startsWith(`${this.uri}/`))
        .map((path) => path.slice(this.uri.length + 1).split("/")[0] ?? ""),
    );
    return [...names].map((name) =>
      disk.has(`${this.uri}/${name}`)
        ? new FakeFile(this.uri, name)
        : new FakeDirectory(this.uri, name),
    );
  }
}

class FakeFile {
  uri: string;
  rename(name: string) {
    this.uri = this.uri.slice(0, this.uri.lastIndexOf("/") + 1) + name;
  }
  async move(folder: FakeDirectory, options: { overwrite: boolean }) {
    const target = folder.uri + "/" + this.name;
    if (!options.overwrite && disk.has(target)) {
      throw Object.assign(new Error("File exists"), { code: "ERR_DESTINATION_ALREADY_EXISTS" });
    }
    // The provider can change the name after the check.
    this.uri = target.replace(" (2).pdf", " (2) (1).pdf");
    disk.set(this.uri, bytesOf("new"));
  }
  constructor(...parts: unknown[]) {
    this.uri = pathOf(parts);
  }
  get parentDirectory() {
    return new FakeDirectory(this.uri.slice(0, this.uri.lastIndexOf("/")));
  }
  get name() {
    return this.uri.slice(this.uri.lastIndexOf("/") + 1);
  }
  get exists() {
    return disk.has(this.uri);
  }
  get size() {
    return disk.get(this.uri)?.byteLength ?? 0;
  }
  async write(bytes: Uint8Array) {
    disk.set(this.uri, bytes);
  }
  open() {
    return {
      readBytes: async (length: number) => (await this.bytes()).slice(0, length),
      close: () => undefined,
    };
  }
  async bytes() {
    const bytes = disk.get(this.uri);
    if (bytes === undefined) throw new Error(`No file ${this.uri}.`);
    return bytes;
  }
  delete() {
    disk.delete(this.uri);
  }
  async copy(target: FakeFile) {
    disk.set(target.uri, bytesOf("partial"));
    disk.set(target.uri, await this.bytes());
  }
  moveSync(target: FakeFile) {
    if (moves.fail || !this.exists) throw new Error("The move failed.");
    disk.set(target.uri, disk.get(this.uri) ?? new Uint8Array());
    disk.delete(this.uri);
  }
}

// The start steps in their order: the backup exclusion of a folder, and the open of a database.
const startSteps: string[] = [];
const db = bunSqlDatabase();
void mock.module("expo-sqlite", () => ({
  defaultDatabaseDirectory: "sqlite",
  deleteDatabaseAsync: notInBun,
  openDatabaseAsync: async (name: string) => {
    startSteps.push(`open ${name}`);
    // expo-sqlite accepts a statement with no parameters.
    return {
      ...db,
      getFirstAsync: (sql: string, params: [] = []) => db.getFirstAsync(sql, params),
      getAllAsync: (sql: string, params: [] = []) => db.getAllAsync(sql, params),
      runAsync: (sql: string, params: [] = []) => db.runAsync(sql, params),
    };
  },
}));
void mock.module("expo-file-system", () => ({
  Directory: FakeDirectory,
  File: FakeFile,
  FileMode: {},
  Paths: { cache: new FakeDirectory("cache"), document: new FakeDirectory("document") },
}));
void mock.module("expo-crypto", () => ({
  getRandomBytesAsync: async (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)),
  randomUUID: () => nodeCrypto.randomUUID(),
}));
void mock.module("react-native-quick-crypto", () => ({ default: nodeCrypto }));
void mock.module("react-native-quick-base64", () => ({
  fromByteArray: base64,
}));
void mock.module("expo-secure-store", () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItemAsync: async () => "ab".repeat(32),
  setItemAsync: notInBun,
}));
void mock.module("image-pipeline", () => ({
  createFrameDetector: notInBun,
  getImagePipeline: () => ({
    process: async (
      input: string,
      corners: unknown,
      output: string,
      filter: string,
      intensity: number,
      removeShadows: boolean,
    ) => {
      nativeInputs.push(disk.get(input));
      nativeCorners.push(corners);
      nativeFilters.push([filter, intensity, removeShadows]);
      disk.set(output, bytesOf("page"));
      // With no corners from the caller and no outline: Nitro gives no corners property. With
      // corners from the caller: Nitro gives no detect property.
      const detect = corners === undefined ? { detect: { confidence: 0.2, detectMs: 1 } } : {};
      return {
        width: 4032,
        height: 3024,
        sourceWidth: 4032,
        sourceHeight: 3024,
        filterMs: 7,
        autoChoice: filter === "auto" ? "greyscale" : filter,
        blurry: true,
        glare: false,
        ...detect,
      };
    },
    writePdf: async (_pages: unknown, _title: string, output: string) => {
      disk.set(output, bytesOf("pdf"));
      return 3;
    },
    resize: async (_input: string, output: string) => {
      disk.set(output, bytesOf("thumbnail"));
      return { width: 400, height: 300, totalMs: 1 };
    },
    preparePreview: async (input: string, corners: unknown, output: string, edge: number) => {
      nativeInputs.push(disk.get(input));
      nativeCorners.push(corners);
      previewEdges.push(edge);
      disk.set(output, bytesOf("base"));
      if (previewFailure === "base") throw new Error("Cannot make the base.");
      return { width: edge, height: 960, decodeMs: 1, perspectiveMs: 2, encodeMs: 3 };
    },
    previewFilter: async (
      input: string,
      output: string,
      filter: string,
      intensity: number,
      removeShadows: boolean,
    ) => {
      nativeInputs.push(disk.get(input));
      nativeFilters.push([filter, intensity, removeShadows]);
      previewOutputs.push(output);
      disk.set(output, bytesOf("preview"));
      if (previewFailure === "filter") throw new Error("Cannot filter the base.");
      return {
        width: 1280,
        height: 960,
        decodeMs: 1,
        filterMs: 2,
        encodeMs: 3,
        autoChoice: filter === "auto" ? "greyscale" : filter,
      };
    },
    prepareCrop: async (input: string, display: string, displayEdge: number) => {
      disk.set(display, bytesOf("display copy"));
      return {
        sourceWidth: 4032,
        sourceHeight: 3024,
        displayWidth: displayEdge,
        displayHeight: (displayEdge * 3) / 4,
        segments: [{ start: { x: 0, y: 10 }, end: { x: 4032, y: 10 } }],
        // Nitro gives no outline property when the detector found no outline.
        ...(input === "page.jpg"
          ? {
              outline: {
                topLeft: { x: 1, y: 2 },
                topRight: { x: 30, y: 2 },
                bottomRight: { x: 30, y: 40 },
                bottomLeft: { x: 1, y: 40 },
              },
            }
          : {}),
      };
    },
  }),
}));
const inbox = "app/tmp/com.pulgueta.devicescan-Inbox";
let selection: string[] | Error = [];
const fileOptions: unknown[] = [];
void mock.module("expo", () => ({
  requireNativeModule: (name: string) => {
    if (name === "DocumentImport")
      return {
        convertToJpeg: async (path: string, out: string) => {
          disk.set(out, jpeg("partial"));
          const code = new TextDecoder().decode(disk.get(path)).slice(16);
          if (code) throw Object.assign(new Error("Conversion failed."), { code });
          disk.set(out, jpeg("converted"));
          return { width: 400, height: 300 };
        },
        renderPdfPage: async (_path: string, _index: number, out: string) => {
          disk.set(out, jpeg("drawn"));
          return { width: 1280, height: 960 };
        },
        pdfInfo: async (path: string) => {
          if (new TextDecoder().decode(disk.get(path)) === "%PDF-1.7")
            return { pageCount: 1, isLocked: false };
          throw Object.assign(new Error("Locked."), { code: "locked" });
        },
      };
    if (name !== "FileSystem") throw new Error("No module");
    return {
      pickFileAsync: async (options: { multipleFiles: boolean }) => {
        fileOptions.push(options);
        if (selection instanceof Error) throw selection;
        const files = selection.map((uri) => new FakeFile(uri));
        return options.multipleFiles ? files : files[0];
      },
    };
  },
}));
const picked = { canceled: false, assets: [{ uri: "cache/ImagePicker/photo.jpg" }] };
const shares: { uri: string; mimeType: string; UTI: string }[] = [];
void mock.module("expo-sharing", () => ({
  shareAsync: async (uri: string, options: { mimeType: string; UTI: string }) => {
    // A read that uses the edit queue must finish while the sheet is open.
    await getBatch();
    shares.push({ uri, ...options });
  },
}));
void mock.module("expo-image-picker", () => ({
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: "compatible" },
  launchImageLibraryAsync: async () => {
    disk.set("cache/ImagePicker/photo.jpg", jpeg("photo"));
    return picked;
  },
}));

// The local module of the app. The adapter calls it only on iOS.
process.env.EXPO_OS = "ios";
const excluded = new Set<string>();
void mock.module("../modules/backup-exclusion", () => ({
  backupExclusionModule: () => ({
    excludeFolder: async (path: string) => {
      startSteps.push(`exclude ${path}`);
      excluded.add(path);
    },
    isFolderExcluded: async (path: string) => excluded.has(path),
  }),
}));

const buttonStates: boolean[] = [];
const buttonListeners = new Set<() => void>();
void mock.module("../modules/capture-buttons", () => ({
  captureButtonsModule: () => ({
    setActive: (active: boolean) => buttonStates.push(active),
    addListener: (name: string, press: () => void) => {
      expect(name).toBe("onCapturePress");
      buttonListeners.add(press);
      return { remove: () => buttonListeners.delete(press) };
    },
  }),
}));

// The camera view and its hooks are native. The composition root only passes them on.
void mock.module("./capture/infrastructure/document-camera", () => ({
  DocumentCameraView: notInBun,
  useDocumentCamera: notInBun,
  useCameraAccess: notInBun,
  useLiveOutline: notInBun,
}));

// Files that a crash left in the temporary folders.
disk.set("document/pages/.page-x.0011223344556677.tmp", bytesOf("left"));
disk.set("cache/export/left.pdf", bytesOf("left"));
disk.set("cache/work/left-page.jpg", bytesOf("left"));
disk.set(`${inbox}/left.jpg`, bytesOf("left"));
disk.set("cache/ImagePicker/left-photo.jpg", bytesOf("left"));
disk.set("app/tmp/0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9.jpeg", bytesOf("left"));

const {
  captureButtons,
  closeFilterPreview,
  cropDocumentPage,
  cropPage,
  deleteDocument,
  deleteOriginals,
  deletePage,
  discardCurrentBatch,
  filterBatch,
  filterDocument,
  filterPage,
  getAutoCaptureSetting,
  getLensSetting,
  getBatch,
  getCaptureModeSetting,
  getDocument,
  getPageImage,
  getScanDestination,
  getThumbnail,
  importSelectedImages,
  keepPage,
  listRows,
  movePage,
  openDocumentCrop,
  openDocumentFilterPreview,
  openFilterPreview,
  openPageCrop,
  originalsSpace,
  recordSave,
  recordShare,
  renderFilterPreview,
  rotatePage,
  saveCurrentBatch,
  setAutoCaptureSetting,
  setLensSetting,
  setCaptureModeSetting,
  shareDocument,
  startApp,
  takePhotoWithCamera,
} = await import("./composition-root");
const { nitroImagePipeline } = await import("./imaging/infrastructure/nitro-image-pipeline");

const importControl = { progress: () => undefined, stopped: () => false, added: () => undefined };

const now = new Date("2026-12-09T13:02:00Z");
setSystemTime(now);
// The app uses the zone of the computer that runs the tests.
const localOffset = (instant: Date) => -instant.getTimezoneOffset();

const all = { docType: "all", query: "" } as const;

/** A fake camera that writes a photo into the work folder. */
const photoCamera = {
  takePhoto: async () => {
    disk.set("cache/work/camera-photo", bytesOf("photo"));
    return "camera-photo";
  },
};

describe("the app with the encrypted database", () => {
  test("removes the files that a crash left, excludes the library folders from the backup, then opens the library database once", async () => {
    await Promise.all([startApp(), startApp()]);

    expect(startSteps).toEqual(["exclude sqlite", "exclude document/pages", "open library.db"]);
    expect([...disk.keys()]).toEqual([]);
  });

  test("starts with an empty library and no sample data", async () => {
    expect(await listRows(all)).toEqual([]);
  });

  test("gives nothing for an unknown document", async () => {
    expect(await getDocument("unknown")).toBeNull();
  });

  test("imports a photo into the batch, then saves it as a document with a thumbnail and a routing slip", async () => {
    const result = await importSelectedImages("photos", importControl);
    if (result.outcome !== "added") throw new Error(`The import failed: ${result.outcome}.`);
    const { documentId } = result.batch;
    // The open batch is not in the Library.
    expect(await listRows(all)).toEqual([]);
    expect((await getBatch())?.pages).toHaveLength(1);

    await saveCurrentBatch(documentId);

    expect(await getBatch()).toBeNull();
    const rows = await listRows(all);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: documentId,
      title: formatScanTitle(now, localOffset),
      detail: `1 page · ${formatDayMonth(now, localOffset)}`,
      routeTag: "Phone only",
      leftPhone: false,
    });

    const thumbnail = rows[0]?.thumbnailFile ?? "";
    expect(await getThumbnail(thumbnail)).toBe(`data:image/jpeg;base64,${base64("thumbnail")}`);

    const detail = await getDocument(documentId);
    expect(detail?.steps.map((step) => step.title)).toEqual([
      "Imported",
      "Cleaned on this phone",
      "Encrypted on this phone",
    ]);
    expect(detail?.closingLine).toBe("This scan did not leave this phone.");
    // The processed page, not the original photo.
    expect(await getPageImage(detail?.pageFile ?? "")).toBe(
      `data:image/jpeg;base64,${base64("page")}`,
    );
  });

  test("keeps no plain file and stores only encrypted page files", async () => {
    const files = [...disk.keys()].sort();

    expect(files.filter((path) => !path.startsWith("document/pages/"))).toEqual([]);
    expect(files).toHaveLength(3);
    for (const path of files) {
      const text = new TextDecoder().decode(disk.get(path));
      expect(["page", "photo", "thumbnail"]).not.toContain(text);
    }
  });

  test("keeps a new scan on this phone", async () => {
    expect(await getScanDestination()).toEqual({ lead: "Stays on", emphasis: "this phone" });
  });

  test("gives null corners, not undefined, when the native detector found no outline", async () => {
    // The import records "no outline found" only when the corners are null.
    const run = await nitroImagePipeline.process("photo.jpg", null, "page.jpg", "auto", 0.4, false);
    disk.delete("page.jpg");

    expect(nativeCorners.at(-1)).toBeUndefined();
    expect(nativeFilters.at(-1)).toEqual(["auto", 0.4, false]);
    expect(run).toMatchObject({ filterMs: 7, autoChoice: "greyscale", blurry: true, glare: false });
    expect(run.detect).toEqual({ corners: null, confidence: 0.2, detectMs: 1 });
  });

  test("gives a null detection, not undefined, when the caller gave the corners", async () => {
    const corners = {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 10, y: 0 },
      bottomRight: { x: 10, y: 10 },
      bottomLeft: { x: 0, y: 10 },
    };

    const run = await nitroImagePipeline.process(
      "photo.jpg",
      corners,
      "page.jpg",
      "whiteboard",
      0.6,
      true,
    );
    disk.delete("page.jpg");

    expect(nativeCorners.at(-1)).toBe(corners);
    expect(nativeFilters.at(-1)).toEqual(["whiteboard", 0.6, true]);
    expect(run.detect).toBeNull();
  });

  test("passes the preview paths, corners, size and settings to Nitro and gives both results", async () => {
    const corners = {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 4000, y: 0 },
      bottomRight: { x: 4000, y: 3000 },
      bottomLeft: { x: 0, y: 3000 },
    };
    disk.set("input", bytesOf("source"));
    try {
      expect(await nitroImagePipeline.preparePreview("input", corners, "base", 1280)).toEqual({
        width: 1280,
        height: 960,
        decodeMs: 1,
        perspectiveMs: 2,
        encodeMs: 3,
      });
      expect(nativeInputs.at(-1)).toEqual(bytesOf("source"));
      expect(nativeCorners.at(-1)).toEqual(corners);
      expect(await nitroImagePipeline.previewFilter("base", "out", "auto", 0.7, true)).toEqual({
        width: 1280,
        height: 960,
        decodeMs: 1,
        filterMs: 2,
        encodeMs: 3,
        autoChoice: "greyscale",
      });
      expect(nativeInputs.at(-1)).toEqual(bytesOf("base"));
      expect(nativeFilters.at(-1)).toEqual(["auto", 0.7, true]);
      expect(disk.get("out")).toEqual(bytesOf("preview"));
    } finally {
      for (const path of ["input", "base", "out"]) disk.delete(path);
    }
  });

  test("gives the crop aid with a null outline, not undefined, when the native detector found none", async () => {
    expect(await nitroImagePipeline.prepareCrop("flat.jpg", "display.jpg", 2048)).toEqual({
      sourceWidth: 4032,
      sourceHeight: 3024,
      displayWidth: 2048,
      displayHeight: 1536,
      segments: [{ start: { x: 0, y: 10 }, end: { x: 4032, y: 10 } }],
      outline: null,
    });
    disk.delete("display.jpg");
  });

  test("gives the outline of the native detector in the crop aid", async () => {
    const aid = await nitroImagePipeline.prepareCrop("page.jpg", "display.jpg", 2048);
    disk.delete("display.jpg");

    expect(aid.outline).toEqual({
      topLeft: { x: 1, y: 2 },
      topRight: { x: 30, y: 2 },
      bottomRight: { x: 30, y: 40 },
      bottomLeft: { x: 1, y: 40 },
    });
  });

  test("makes a new document from a photo of the camera, with the step Captured", async () => {
    const before = new Set(disk.keys());

    const result = await takePhotoWithCamera(photoCamera);
    if (result.outcome !== "added") throw new Error(`The capture failed: ${result.outcome}.`);
    await saveCurrentBatch(result.batch.documentId);

    expect(nativeFilters.at(-1)).toEqual(["auto", 1, false]);
    const detail = await getDocument(result.batch.documentId);
    expect(detail?.steps[1]?.detail).toBe(formatTime(now, localOffset));
    expect(detail?.steps.map((step) => step.title)).toEqual([
      "Captured",
      "Cleaned on this phone",
      "Encrypted on this phone",
    ]);
    // Only three new encrypted page files. No plain file stays.
    const added = [...disk.keys()].filter((path) => !before.has(path));
    expect(added.filter((path) => !path.startsWith("document/pages/"))).toEqual([]);
    expect(added).toHaveLength(3);
  });

  test("keeps an interrupted batch, and its discard removes its rows and its page files", async () => {
    const before = new Set(disk.keys());
    await takePhotoWithCamera(photoCamera);
    const result = await takePhotoWithCamera(photoCamera);
    if (result.outcome !== "added") throw new Error(`The capture failed: ${result.outcome}.`);
    expect(result.batch.pages).toHaveLength(2);
    expect([...disk.keys()].filter((path) => !before.has(path))).toHaveLength(6);

    // The open batch is in the library, but not in the list.
    expect(await getBatch()).toEqual(result.batch);
    expect((await listRows(all)).map((row) => row.id)).not.toContain(result.batch.documentId);

    await discardCurrentBatch(result.batch.documentId);

    expect(await getBatch()).toBeNull();
    expect(await getDocument(result.batch.documentId)).toBeNull();
    expect(new Set(disk.keys())).toEqual(before);
  });

  test("gives the camera failure when the camera does not take the photo", async () => {
    const camera = {
      takePhoto: async () => {
        throw new Error("The camera stopped.");
      },
    };

    expect(await takePhotoWithCamera(camera)).toEqual({
      outcome: "failed",
      reason: "camera",
      message: "The camera stopped.",
    });
  });

  test("removes the temporary photo file of the camera when the capture fails after it wrote the file", async () => {
    // The camera writes the photo file before the capture ends, and the capture can fail after
    // that. Then the app does not get the path of the file. (This test runs as iOS: the folder "tmp"
    // of the app.)
    const left = "app/tmp/1A2B3C4D-5E6F-7081-9203-A4B5C6D7E8F9.jpeg";
    const camera = {
      takePhoto: async () => {
        disk.set(left, bytesOf("photo"));
        throw new Error("The capture failed after the write.");
      },
    };

    const result = await takePhotoWithCamera(camera);

    expect(result).toMatchObject({ outcome: "failed", reason: "camera" });
    expect([...disk.keys()].filter((path) => path.startsWith("app/tmp/"))).toEqual([]);
  });

  test("keeps the lens id in the library database", async () => {
    expect(await getLensSetting()).toBeNull();
    await setLensSetting("back-2");
    expect(await getLensSetting()).toBe("back-2");
  });

  test("keeps the auto-capture switch in the library database, on for a new installation", async () => {
    expect(await getAutoCaptureSetting()).toBe(true);
    await setAutoCaptureSetting(false);
    expect(await getAutoCaptureSetting()).toBe(false);
    await setAutoCaptureSetting(true);
    expect(await getAutoCaptureSetting()).toBe(true);
  });

  test("keeps the capture mode in the library database, batch mode for a new installation", async () => {
    expect(await getCaptureModeSetting()).toBe("batch");
    await setCaptureModeSetting("single");
    expect(await getCaptureModeSetting()).toBe("single");
    await setCaptureModeSetting("batch");
    expect(await getCaptureModeSetting()).toBe("batch");
  });

  test("removes the copy of the picker when the move into the work folder fails", async () => {
    moves.fail = true;
    const result = await importSelectedImages("photos", importControl);
    moves.fail = false;

    expect(result).toMatchObject({ outcome: "failed", reason: "other" });
    expect([...disk.keys()].filter((path) => !path.startsWith("document/pages/"))).toEqual([]);
  });

  test("saves the batch with the page of a page job that runs when Save starts", async () => {
    const before = new Set(disk.keys());
    const first = await takePhotoWithCamera(photoCamera);
    if (first.outcome !== "added") throw new Error(`The capture failed: ${first.outcome}.`);
    const { documentId } = first.batch;
    const held = heldCamera();

    const job = takePhotoWithCamera(held.camera);
    const save = saveCurrentBatch(documentId);
    held.release();
    const [result] = await Promise.all([job, save]);

    expect(result).toMatchObject({ outcome: "added" });
    expect(await getBatch()).toBeNull();
    expect((await listRows(all)).find((row) => row.id === documentId)?.detail).toStartWith(
      "2 pages",
    );
    expect(await capturedPayloads(documentId)).toEqual([{ pageCount: 2, source: "camera" }]);
    // No file is removed: the three encrypted page files of each page stay.
    expect([...disk.keys()].filter((path) => !before.has(path))).toHaveLength(6);
  });

  test("discards all pages of the batch, also the page of a page job that runs when Discard starts", async () => {
    const before = new Set(disk.keys());
    const first = await takePhotoWithCamera(photoCamera);
    if (first.outcome !== "added") throw new Error(`The capture failed: ${first.outcome}.`);
    const { documentId } = first.batch;
    const held = heldCamera();

    const job = takePhotoWithCamera(held.camera);
    const discard = discardCurrentBatch(documentId);
    held.release();
    const [result] = await Promise.all([job, discard]);

    expect(result).toMatchObject({ outcome: "added" });
    expect(await getBatch()).toBeNull();
    expect(await getDocument(documentId)).toBeNull();
    expect(new Set(disk.keys())).toEqual(before);
  });
});

describe("the review actions with the encrypted database (T8b)", () => {
  test("saves the batch without the page of a delete that runs when Save starts, and the rows and the files agree", async () => {
    const before = new Set(disk.keys());
    const { documentId, pageIds } = await batchOf(2);
    const held = heldCamera();

    const job = takePhotoWithCamera(held.camera);
    const [first = ""] = pageIds;
    const remove = deletePage(documentId, first);
    const save = saveCurrentBatch(documentId);
    held.release();
    await Promise.all([job, remove, save]);

    expect(await getBatch()).toBeNull();
    const rows = await pageRows(documentId);
    expect(rows.map((row) => row.position)).toEqual([0, 1]);
    expect(rows.map((row) => row.id)).not.toContain(first);
    expect(await capturedPayloads(documentId)).toEqual([{ pageCount: 2, source: "camera" }]);
    expect((await listRows(all)).find((row) => row.id === documentId)?.detail).toStartWith(
      "2 pages",
    );
    // The three encrypted files of each page that stays, and no other file.
    expect([...disk.keys()].filter((path) => !before.has(path)).toSorted()).toEqual(
      filesOf(rows).toSorted(),
    );
  });

  test("saves the batch with the turned page of a rotate that runs when Save starts", async () => {
    const before = new Set(disk.keys());
    const { documentId, pageIds } = await batchOf(1);
    const [old] = await pageRows(documentId);
    nativeCorners.length = 0;

    const [first = ""] = pageIds;
    const rotate = rotatePage(documentId, first);
    const save = saveCurrentBatch(documentId);
    await Promise.all([rotate, save]);

    const rows = await pageRows(documentId);
    expect(rows).toMatchObject([{ id: first, rotation: 90, original_file: old?.original_file }]);
    expect(rows[0]?.image_file).not.toBe(old?.image_file);
    // The camera fake finds no outline: the corners are the full photo, turned a quarter.
    expect(nativeCorners).toEqual([
      {
        topLeft: { x: 0, y: 3024 },
        topRight: { x: 0, y: 0 },
        bottomRight: { x: 4032, y: 0 },
        bottomLeft: { x: 4032, y: 3024 },
      },
    ]);
    expect(await capturedPayloads(documentId)).toEqual([{ pageCount: 1, source: "camera" }]);
    // The new page file and thumbnail, the original, and no plain file.
    expect([...disk.keys()].filter((path) => !before.has(path)).toSorted()).toEqual(
      filesOf(rows).toSorted(),
    );
  });

  test("opens the crop of a page with no plain file left, then saves the batch with the page of a crop that runs when Save starts (T9b)", async () => {
    const before = new Set(disk.keys());
    const { documentId, pageIds } = await batchOf(1);
    const [first = ""] = pageIds;
    const [old] = await pageRows(documentId);

    const start = await openPageCrop(documentId, first);
    // The camera fake finds no outline: the crop is the full photo.
    expect(start).toMatchObject({
      pictureUri: `data:image/jpeg;base64,${base64("display copy")}`,
      source: { width: 4032, height: 3024 },
      quad: {
        topLeft: { x: 0, y: 0 },
        topRight: { x: 4032, y: 0 },
        bottomRight: { x: 4032, y: 3024 },
        bottomLeft: { x: 0, y: 3024 },
      },
      rotation: 0,
      noOutlineFound: true,
    });

    nativeCorners.length = 0;
    const quad = {
      topLeft: { x: 100, y: 120 },
      topRight: { x: 3900, y: 100 },
      bottomRight: { x: 3950, y: 2900 },
      bottomLeft: { x: 80, y: 2950 },
    };
    const crop = cropPage(documentId, first, quad, start.source);
    const save = saveCurrentBatch(documentId);
    await Promise.all([crop, save]);

    const rows = await pageRows(documentId);
    expect(rows).toMatchObject([{ id: first, rotation: 0, original_file: old?.original_file }]);
    expect(rows[0]?.image_file).not.toBe(old?.image_file);
    expect(nativeCorners).toEqual([quad]);
    const stored = await db.getFirstAsync<{ crop_quad: string }>(
      "SELECT crop_quad FROM pages WHERE id = ?",
      [first],
    );
    // The new crop, and no record that no outline was found.
    expect(JSON.parse(stored?.crop_quad ?? "null")).toEqual(quad);
    expect(await capturedPayloads(documentId)).toEqual([{ pageCount: 1, source: "camera" }]);
    // The new page file and thumbnail, the original, and no plain file.
    expect([...disk.keys()].filter((path) => !before.has(path)).toSorted()).toEqual(
      filesOf(rows).toSorted(),
    );
  });

  test("retakes a page with the camera: the row keeps its place, its rotation is 0, and the old files go", async () => {
    const before = new Set(disk.keys());
    const { documentId, pageIds } = await batchOf(2);
    const [first = "", second = ""] = pageIds;
    await rotatePage(documentId, second);
    const [, secondRow] = await pageRows(documentId);
    expect(secondRow?.rotation).toBe(90);

    const result = await takePhotoWithCamera(photoCamera, undefined, second);

    expect(result).toMatchObject({ outcome: "added" });
    const rows = await pageRows(documentId);
    expect(rows.map((row) => [row.id, row.position])).toEqual([
      [first, 0],
      [second, 1],
    ]);
    expect(rows[1]?.image_file).not.toBe(secondRow?.image_file);
    expect(rows[1]?.rotation).toBe(0);
    expect([...disk.keys()].filter((path) => !before.has(path)).toSorted()).toEqual(
      filesOf(rows).toSorted(),
    );
    await discardCurrentBatch(documentId);
  });

  test("uses the original photo for each of ten edits in the batch queue", async () => {
    const before = new Set(disk.keys());
    const { documentId, pageIds } = await batchOf(1);
    const [id = ""] = pageIds;
    const size = { width: 4032, height: 3024 };
    const crop = {
      topLeft: { x: 100, y: 120 },
      topRight: { x: 3900, y: 100 },
      bottomRight: { x: 3950, y: 2900 },
      bottomLeft: { x: 80, y: 2950 },
    };
    const start = nativeInputs.length;
    try {
      await Promise.all([
        filterPage(documentId, id, "colour", 0),
        rotatePage(documentId, id),
        cropPage(documentId, id, { ...crop, topLeft: { x: 200, y: 300 } }, size),
        filterPage(documentId, id, "greyscale", 1),
        rotatePage(documentId, id),
        filterPage(documentId, id, "whiteboard", 0.6),
        filterPage(documentId, id, "whiteboard", 0.8),
        cropPage(documentId, id, crop, size),
        rotatePage(documentId, id),
        filterPage(documentId, id, "faded-text", 0.2),
      ]);

      expect(nativeInputs.slice(start)).toEqual(Array.from({ length: 10 }, () => bytesOf("photo")));
      // Three turns put the top right corner of the last crop at the top left.
      expect(nativeCorners.at(-1)).toEqual({
        topLeft: crop.topRight,
        topRight: crop.bottomRight,
        bottomRight: crop.bottomLeft,
        bottomLeft: crop.topLeft,
      });
      expect(nativeFilters.slice(-10).map(([, , shadows]) => shadows)).toEqual(
        Array(10).fill(false),
      );
      expect(nativeFilters.at(-1)).toEqual(["faded-text", 0.2, false]);
      expect((await getBatch())?.pages[0]).toMatchObject({
        filter: "faded-text",
        filterIntensity: 0.2,
      });
      expect(
        await db.getAllAsync("SELECT kind FROM document_events WHERE document_id = ?", [
          documentId,
        ]),
      ).toEqual([]);
    } finally {
      await discardCurrentBatch(documentId);
    }
    expect(new Set(disk.keys())).toEqual(before);
  });

  test("moves a page, and deletes the last page with the batch", async () => {
    const before = new Set(disk.keys());
    const { documentId, pageIds } = await batchOf(2);
    const [first = "", second = ""] = pageIds;

    await movePage(documentId, second, -1);
    expect((await pageRows(documentId)).map((row) => row.id)).toEqual([second, first]);
    await deletePage(documentId, first);
    await deletePage(documentId, second);

    expect(await getBatch()).toBeNull();
    expect(new Set(disk.keys())).toEqual(before);
  });
});

const workPaths = () => [...disk.keys()].filter((path) => path.startsWith("cache/work/"));
const failure = (job: Promise<unknown>) => job.then(() => "no error", String);

test("a batch filter skips the PDF page and changes the camera pages", async () => {
  const { documentId, pageIds } = await batchOf(3);
  const [first = "", pdf = ""] = pageIds;
  try {
    const store = sqliteDocumentRepository(db);
    const item = (await store.findDraft())?.pages[1];
    if (!item) throw new Error("The second page is missing.");
    const { quality: _quality, noOutlineFound: _outline, ...page } = item;
    await store.replaceDraftPage(
      documentId,
      { ...page, isPdf: true, filter: "original" },
      "import",
    );
    const start = nativeFilters.length;
    await filterBatch(documentId, "colour", 0.4, { pageId: first, removeShadows: true });
    expect(nativeFilters.slice(start)).toEqual([
      ["colour", 0.4, true],
      ["colour", 0.4, false],
    ]);
    expect((await getBatch())?.pages[1]).toMatchObject({
      id: pdf,
      imageFile: page.imageFile,
      filter: "original",
      filterIntensity: 1,
    });
    expect(await openFilterPreview(documentId, pdf)).toEqual({
      message: "PDF pages keep their look.",
      settings: null,
      picture: null,
    });
    expect(workPaths()).toEqual([]);
  } finally {
    await discardCurrentBatch(documentId);
  }
});

test("Keep page applies only to this photo, also after a filter and a crop", async () => {
  const { documentId, pageIds } = await batchOf(2);
  const [first = ""] = pageIds;
  try {
    const start = await openPageCrop(documentId, first);
    await cropPage(documentId, first, start.quad, start.source);
    const selected = (await getBatch())?.pages[0];
    expect(selected?.quality).toBe("blur");
    if (!selected) throw new Error("The first page is missing.");

    await Promise.all([
      keepPage(documentId, selected),
      filterBatch(documentId, "colour", 0.5, { pageId: first, removeShadows: true }),
      cropPage(documentId, first, { ...start.quad, topLeft: { x: 100, y: 100 } }, start.source),
    ]);
    expect((await getBatch())?.pages.map((p) => p.quality)).toEqual(["kept", "blur"]);

    const retake = await takePhotoWithCamera(photoCamera, undefined, first);
    expect(retake.outcome).toBe("added");
    await cropPage(documentId, first, start.quad, start.source);
    await keepPage(documentId, selected);
    expect((await getBatch())?.pages[0]?.quality).toBe("blur");
  } finally {
    await discardCurrentBatch(documentId);
  }
});

test("queues saved edits after Save, crops one page and filters all pages without an event", async () => {
  const { documentId, pageIds } = await batchOf(2);
  const [first = "", second = ""] = pageIds;
  expect(await failure(openDocumentCrop(documentId, second))).toContain("not in the document");
  const [, start] = await Promise.all([
    saveCurrentBatch(documentId),
    openDocumentCrop(documentId, second),
  ]);
  const before = await getDocument(documentId);
  const crop = { ...start.quad, topLeft: { x: 100, y: 100 } };
  const [, , handle] = await Promise.all([
    cropDocumentPage(documentId, second, crop, start.source),
    filterDocument(documentId, "greyscale", 0.7, { pageId: second, removeShadows: true }),
    openDocumentFilterPreview(documentId, second),
  ]);
  if ("message" in handle) throw new Error(handle.message);
  await closeFilterPreview(handle);
  expect(nativeFilters.slice(-3)).toEqual([
    ["auto", 1, false],
    ["greyscale", 0.7, false],
    ["greyscale", 0.7, true],
  ]);
  expect(handle).toMatchObject({ filter: "greyscale", filterIntensity: 0.7, removeShadows: true });
  expect(nativeCorners.at(-1)).toEqual(crop);
  const after = await getDocument(documentId);
  expect(after?.pages).toMatchObject([
    { id: first, noOutlineFound: true, filter: "greyscale", filterIntensity: 0.7 },
    { id: second, noOutlineFound: false, filter: "greyscale", filterIntensity: 0.7 },
  ]);
  expect(after?.pageFile).not.toBe(before?.pageFile);
  expect(after?.pageFile).toBe(after?.pages[0]?.imageFile);
  expect(after?.steps).toEqual(before?.steps);
  expect(workPaths()).toEqual([]);
});

describe("the filter preview and the batch filter", () => {
  test("a switch change updates only the page in the preview, before and after Save", async () => {
    const { documentId, pageIds } = await batchOf(2);
    const [first = "", second = ""] = pageIds;
    try {
      const start = nativeFilters.length;
      await filterBatch(documentId, "auto", 1, { pageId: second, removeShadows: true });
      expect(nativeFilters.slice(start)).toEqual([["auto", 1, true]]);
      const handle = await openFilterPreview(documentId, second);
      if ("message" in handle) throw new Error(handle.message);
      await closeFilterPreview(handle);
      expect(handle.removeShadows).toBe(true);
      await rotatePage(documentId, second);
      expect(nativeFilters.at(-1)).toEqual(["auto", 1, true]);
      await saveCurrentBatch(documentId);
    } finally {
      if (await getBatch()) await discardCurrentBatch(documentId);
    }
    const before = await getDocument(documentId);
    const start = nativeFilters.length;
    await filterDocument(documentId, "auto", 1, { pageId: first, removeShadows: true });
    expect(nativeFilters.slice(start)).toEqual([["auto", 1, true]]);
    const after = await getDocument(documentId);
    expect(after?.pages[0]?.imageFile).not.toBe(before?.pages[0]?.imageFile);
    expect(after?.pages[1]?.imageFile).toBe(before?.pages[1]?.imageFile);
    expect(after?.steps).toEqual(before?.steps);
  });

  test("opens the turned crop after queued edits and uses only the base while the queue is busy", async () => {
    const {
      documentId,
      pageIds: [pageId = ""],
    } = await batchOf(1);
    const held = heldCamera();
    try {
      const [, , handle] = await Promise.all([
        rotatePage(documentId, pageId),
        filterPage(documentId, pageId, "colour", 0.2),
        openFilterPreview(documentId, pageId),
      ]);
      if ("message" in handle) throw new Error(handle.message);
      expect(handle).toMatchObject({ documentId, pageId, filter: "colour", filterIntensity: 0.2 });
      expect(previewEdges.at(-1)).toBe(1280);
      expect(nativeInputs.at(-1)).toEqual(bytesOf("photo"));
      expect(nativeCorners.at(-1)).toEqual({
        topLeft: { x: 0, y: 3024 },
        topRight: { x: 0, y: 0 },
        bottomRight: { x: 4032, y: 0 },
        bottomLeft: { x: 4032, y: 3024 },
      });
      expect(workPaths()).toEqual([`cache/work/${handle.baseName}`]);
      const job = takePhotoWithCamera(held.camera);
      const result = await renderFilterPreview(handle, "auto", 0.4, true);
      expect(result).toMatchObject({
        bytes: bytesOf("preview"),
        width: 1280,
        height: 960,
        autoChoice: "greyscale",
      });
      expect(result.ms).toBeGreaterThanOrEqual(0);
      expect(nativeInputs.at(-1)).toEqual(bytesOf("base"));
      await renderFilterPreview(handle, "auto", 0.4, false);
      expect(previewOutputs.at(-1)).not.toBe(previewOutputs.at(-2));
      expect(workPaths()).toEqual([`cache/work/${handle.baseName}`]);
      await closeFilterPreview(handle);
      await closeFilterPreview(handle);
      expect(nativeFilters.slice(-2)).toEqual([
        ["auto", 0.4, true],
        ["auto", 0.4, false],
      ]);
      expect(handle.removeShadows).toBe(false);
      expect(workPaths()).toEqual([]);
      held.release();
      await job;
    } finally {
      held.release();
      await discardCurrentBatch(documentId);
    }
  });

  test("removes the plain files after a failure and keeps the base only until close", async () => {
    const {
      documentId,
      pageIds: [pageId = ""],
    } = await batchOf(1);
    try {
      expect(await failure(openFilterPreview("other", pageId))).toContain("not in the open batch");
      previewFailure = "base";
      expect(await failure(openFilterPreview(documentId, pageId))).toContain(
        "Cannot make the base",
      );
      expect(workPaths()).toEqual([]);
      previewFailure = "filter";
      const handle = await openFilterPreview(documentId, pageId);
      if ("message" in handle) throw new Error(handle.message);
      const start = previewOutputs.length;
      expect(await failure(renderFilterPreview(handle, "auto", NaN, true))).toContain("intensity");
      expect(previewOutputs).toHaveLength(start);
      expect(await failure(renderFilterPreview(handle, "auto", 1, true))).toContain(
        "Cannot filter",
      );
      expect(workPaths()).toEqual([`cache/work/${handle.baseName}`]);
      await closeFilterPreview(handle);
      expect(workPaths()).toEqual([]);
    } finally {
      previewFailure = undefined;
      await discardCurrentBatch(documentId);
    }
  });

  test("changes all pages in order, skips the page with the same settings and writes no event", async () => {
    const { documentId, pageIds } = await batchOf(3);
    try {
      await filterPage(documentId, pageIds[1] ?? "", "black-and-white", 0.3);
      const start = nativeFilters.length;
      const [, batch] = await Promise.all([
        filterBatch(documentId, "black-and-white", 0.3, {
          pageId: pageIds[0] ?? "",
          removeShadows: true,
        }),
        getBatch(),
      ]);
      expect(nativeFilters.slice(start)).toEqual([
        ["black-and-white", 0.3, true],
        ["black-and-white", 0.3, false],
      ]);
      expect(batch?.pages.map((p) => [p.id, p.filter, p.filterIntensity])).toEqual(
        pageIds.map((id) => [id, "black-and-white", 0.3]),
      );
      expect(
        await db.getAllAsync("SELECT kind FROM document_events WHERE document_id = ?", [
          documentId,
        ]),
      ).toEqual([]);
    } finally {
      await discardCurrentBatch(documentId);
    }
  });

  test("stops at the first missing photo and keeps the earlier change", async () => {
    const { documentId } = await batchOf(3);
    try {
      const rows = await pageRows(documentId);
      disk.delete(`document/pages/${rows[1]?.original_file}`);
      expect(
        await failure(
          filterBatch(documentId, "colour", 0.5, {
            pageId: rows[0]?.id ?? "",
            removeShadows: true,
          }),
        ),
      ).toContain("No file");
      expect((await getBatch())?.pages.map((p) => [p.filter, p.filterIntensity])).toEqual([
        ["colour", 0.5],
        ["auto", 1],
        ["auto", 1],
      ]);
      expect(workPaths()).toEqual([]);
    } finally {
      await discardCurrentBatch(documentId);
    }
  });
});

describe("a reorder of the review", () => {
  test("a move over two places that starts while a delete runs gives an order that agrees with the rows", async () => {
    const before = new Set(disk.keys());
    const { documentId, pageIds } = await batchOf(4);
    const [first = "", second = "", third = "", fourth = ""] = pageIds;

    // The review commits the open delete, then moves the last page of the pages that show (first,
    // third, fourth) to the first place: two places to the left.
    const deleted = deletePage(documentId, second);
    const moved = movePage(documentId, fourth, -2);
    await Promise.all([deleted, moved]);

    expect((await pageRows(documentId)).map((row) => [row.id, row.position])).toEqual([
      [fourth, 0],
      [first, 1],
      [third, 2],
    ]);
    expect((await getBatch())?.pages.map((item) => item.id)).toEqual([fourth, first, third]);
    // A reorder writes no event: the draft has none.
    expect(
      await db.getAllAsync("SELECT kind FROM document_events WHERE document_id = ?", [documentId]),
    ).toEqual([]);
    await discardCurrentBatch(documentId);
    expect(new Set(disk.keys())).toEqual(before);
  });
});

test("records each export and shows the last route in the Library", async () => {
  const { documentId } = await batchOf(1);
  await saveCurrentBatch(documentId);
  const documents = sqliteDocumentRepository(db);
  const events = sqliteDocumentEventLog(db);
  const exportsOfScan = async () =>
    (await events.eventsFor(documentId)).filter((event) => event.kind === "exported");
  const tag = async () => (await listRows(all)).find((row) => row.id === documentId)?.routeTag;
  const shared = {
    kind: "exported" as const,
    documentId,
    occurredAt: now,
    routeId: "share-sheet",
    routeName: "share sheet",
    host: "",
  };

  await recordShare(documentId);
  expect(await exportsOfScan()).toEqual([shared]);
  expect((await documents.findById(documentId))?.routeId).toBe("share-sheet");
  expect(await tag()).toBe("Phone → Share sheet");

  const later = new Date(now.getTime() + 1000);
  setSystemTime(later);
  try {
    await recordSave(documentId);
    expect(await exportsOfScan()).toEqual([
      shared,
      {
        kind: "exported",
        documentId,
        occurredAt: later,
        routeId: "folder",
        routeName: "folder",
        host: "",
      },
    ]);
    expect((await documents.findById(documentId))?.routeId).toBe("folder");
    expect(await tag()).toBe("Phone → Folder");
  } finally {
    setSystemTime(now);
  }
});

/** A batch of `count` pages from the camera. Gives the document id and the page ids. */
async function batchOf(count: number) {
  let result: Awaited<ReturnType<typeof takePhotoWithCamera>> | undefined;
  for (let index = 0; index < count; index++) {
    // oxlint-disable-next-line no-await-in-loop -- One page at a time, as the camera makes them.
    result = await takePhotoWithCamera(photoCamera);
  }
  if (result?.outcome !== "added") throw new Error("The capture failed.");
  return { documentId: result.batch.documentId, pageIds: result.batch.pages.map((p) => p.id) };
}

/** The page rows of a document in their order, from the database. */
function pageRows(documentId: string) {
  return db.getAllAsync<{
    id: string;
    position: number;
    image_file: string;
    original_file: string | null;
    rotation: number;
  }>(
    "SELECT id, position, image_file, original_file, rotation FROM pages WHERE document_id = ? ORDER BY position",
    [documentId],
  );
}

/** The paths of the encrypted page files of the rows: the page, the original and the thumbnail. */
function filesOf(rows: { image_file: string; original_file: string | null }[]) {
  return rows.flatMap((row) => [
    `document/pages/${row.image_file}`,
    `document/pages/${row.image_file}.thumbnail`,
    ...(row.original_file ? [`document/pages/${row.original_file}`] : []),
  ]);
}

/** A camera that gives its photo only after `release`: a page job that is in work. */
function heldCamera() {
  const held = Promise.withResolvers<void>();
  return {
    camera: {
      takePhoto: async () => {
        await held.promise;
        return photoCamera.takePhoto();
      },
    },
    release: () => held.resolve(),
  };
}

/** The page count and the source of each `captured` event of a document, from the database. */
async function capturedPayloads(documentId: string) {
  const rows = await db.getAllAsync<{ payload_json: string }>(
    "SELECT payload_json FROM document_events WHERE document_id = ? AND kind = 'captured'",
    [documentId],
  );
  return rows.map((row): unknown => JSON.parse(row.payload_json));
}

test("release the edit queue while the share sheet is open", async () => {
  const { documentId } = await batchOf(1);
  await saveCurrentBatch(documentId);
  const result = await shareDocument(
    documentId,
    {
      format: "pdf",
      pageSize: "fit",
      size: { kind: "quality", quality: "high" },
    },
    { isOpen: () => true },
  );
  expect(result.kind).toBe("shared");
  expect(shares).toEqual([
    {
      uri: expect.stringMatching(/^file:\/+(?:cache\/export\/).+\.pdf$/),
      mimeType: "application/pdf",
      UTI: "com.adobe.pdf",
    },
  ]);
  expect(new FakeDirectory("cache/export").exists).toBe(false);
  expect((await getDocument(documentId))?.pages).toHaveLength(1);
});

const { folderFiles, folderPicker } = await import("./export/infrastructure/share-save");

test("only the two picker cancel codes give no folder", async () => {
  expect(await folderPicker.pick("ERR_PICKER_CANCELLED")).toBeNull();
  expect(await folderPicker.pick("ERR_FILE_PICKING_CANCELLED")).toBeNull();
  expect(await folderPicker.pick("missing").catch(String)).toContain("No picker");
});

test("keep the old file and remove only the file that the provider made", async () => {
  const folder = "content://tree";
  const old = folder + "/Scan.pdf";
  const added = folder + "/Scan (2) (1).pdf";
  disk.set(old, bytesOf("old"));
  try {
    const files = folderFiles();
    const name = await files.save(folder, "/cache/Scan.pdf", "Scan.pdf", "application/pdf");
    expect(name).toBe("Scan (2) (1).pdf");
    expect(disk.has(added)).toBe(true);
    await files.remove(folder, name);
    expect(disk.has(added)).toBe(false);
    expect(disk.get(old)).toEqual(bytesOf("old"));
  } finally {
    disk.delete(old);
    disk.delete(added);
  }
});

test("the capture buttons adapter starts and stops the native listener", () => {
  let count = 0;
  const stop = captureButtons.listen(() => {
    count++;
  });
  expect(buttonStates).toEqual([true]);
  for (const press of buttonListeners) press();
  expect(count).toBe(1);
  stop();
  expect(buttonStates).toEqual([true, false]);
  expect(buttonListeners.size).toBe(0);
});

describe("Files import", () => {
  test("copies provider files in order and removes the work files after a copy error", async () => {
    await startApp();
    const provider = "content://provider/b.jpg";
    const copy = `${inbox}/a.png`;
    disk.set(provider, jpeg("B"));
    disk.set(copy, jpeg("A"));
    selection = [provider, "content://provider/missing", copy];
    const start = nativeInputs.length;
    try {
      const result = await importSelectedImages("files", importControl);
      expect(fileOptions.at(-1)).toEqual({
        multipleFiles: true,
        mimeTypes: ["image/jpeg", "image/png", "image/heic", "image/heif", "application/pdf"],
      });
      expect(result).toMatchObject({
        outcome: "summary",
        text: "2 pages imported. The app could not open 1 file.",
      });
      expect(nativeInputs.slice(start)).toEqual([jpeg("B"), jpeg("A")]);
      expect(disk.get(provider)).toEqual(jpeg("B"));
      expect(disk.has(copy)).toBe(false);
      expect(new FakeDirectory("cache/work").exists).toBe(false);
      const batch = await getBatch();
      const first = batch?.pages[0]?.id;
      if (!first) throw new Error("No first page");
      expect(result).toMatchObject({
        review: { pageId: first, imported: 2, skipped: 1, stopped: 0 },
      });
      selection = [provider];
      expect(await importSelectedImages("files", importControl, first)).toMatchObject({
        outcome: "added",
      });
      expect(fileOptions.at(-1)).toMatchObject({
        multipleFiles: false,
        mimeTypes: ["image/jpeg", "image/png", "image/heic", "image/heif"],
      });
      expect((await getBatch())?.pages.map((page) => page.id)).toEqual(
        batch.pages.map((page) => page.id),
      );
      expect(disk.get(provider)).toEqual(jpeg("B"));
    } finally {
      disk.delete(provider);
      const batch = await getBatch();
      if (batch) await discardCurrentBatch(batch.documentId);
    }
  });

  test("removes unused copies after a stop but keeps the other temporary files", async () => {
    await startApp();
    const other = "app/tmp/other.jpg";
    disk.set(other, bytesOf("other"));
    selection = [`${inbox}/a.jpg`, `${inbox}/b.jpg`];
    for (const uri of selection) disk.set(uri, jpeg(uri));
    let stop = false;
    try {
      expect(
        await importSelectedImages("files", {
          ...importControl,
          stopped: () => stop,
          added: () => {
            stop = true;
          },
        }),
      ).toMatchObject({ text: "Import stopped. 1 page imported." });
      expect(new FakeDirectory(inbox).exists).toBe(false);
      expect(disk.has(other)).toBe(true);
      expect(new FakeDirectory("cache/work").exists).toBe(false);
    } finally {
      disk.delete(other);
      const batch = await getBatch();
      if (batch) await discardCurrentBatch(batch.documentId);
    }
  });

  test("only the two picker cancel codes give no error", async () => {
    await startApp();
    for (const code of ["ERR_PICKER_CANCELLED", "ERR_FILE_PICKING_CANCELLED", "ERR_NO_PICKER"]) {
      selection = Object.assign(new Error("Picker"), { code });
      disk.set(`${inbox}/left.png`, bytesOf("left"));
      // oxlint-disable-next-line no-await-in-loop -- Each pick uses a different native error.
      const result = await importSelectedImages("files", importControl);
      expect(result.outcome).toBe(code === "ERR_NO_PICKER" ? "failed" : "cancelled");
      expect(new FakeDirectory(inbox).exists).toBe(false);
    }
  });
});

test("skips a missing picker copy and removes the other copies after a stop", async () => {
  await startApp();
  const saved = picked.assets;
  const left = "cache/ImagePicker/left.jpg";
  picked.assets = [{ uri: "cache/ImagePicker/missing.jpg" }, ...saved, { uri: left }];
  disk.set(left, jpeg("left"));
  let stop = false;
  try {
    const result = await importSelectedImages("photos", {
      ...importControl,
      stopped: () => stop,
      added: () => {
        stop = true;
      },
    });
    expect(result).toMatchObject({
      text: "Import stopped. 1 page imported. The app could not open 1 file.",
    });
    expect(new FakeDirectory("cache/ImagePicker").exists).toBe(false);
    expect(new FakeDirectory("cache/work").exists).toBe(false);
  } finally {
    picked.assets = saved;
    const batch = await getBatch();
    if (batch) await discardCurrentBatch(batch.documentId);
  }
});

test("convert a HEIF photo and map native error codes without a work file leak", async () => {
  const saved = picked.assets;
  const uri = "cache/ImagePicker/image.jpg";
  picked.assets = [{ uri }];
  try {
    for (const code of ["unsupported", "too-large", ""]) {
      disk.set(uri, bytesOf("\0\0\0\x10ftypheic0000" + code));
      // oxlint-disable-next-line no-await-in-loop -- Each import uses the same work folder.
      const result = await importSelectedImages("photos", importControl);
      expect(result).toMatchObject(
        code ? { outcome: "failed", reason: code } : { outcome: "added" },
      );
      expect(new FakeDirectory("cache/work").exists).toBe(false);
    }
    expect(nativeInputs.at(-1)).toEqual(jpeg("converted"));
    const pdf = "content://provider/file.png";
    selection = [pdf];
    disk.set(pdf, bytesOf("%PDF-"));
    try {
      expect(await importSelectedImages("files", importControl)).toMatchObject({
        text: "This PDF has a password. The app cannot open it.",
      });
      expect(disk.get(pdf)).toEqual(bytesOf("%PDF-"));
      expect(new FakeDirectory("cache/work").exists).toBe(false);
    } finally {
      disk.delete(pdf);
    }
  } finally {
    picked.assets = saved;
    const batch = await getBatch();
    if (batch) await discardCurrentBatch(batch.documentId);
  }
});

test("keep the drawn PDF page as the original for a later turn", async () => {
  const uri = "content://provider/report.jpg";
  selection = [uri];
  disk.set(uri, bytesOf("%PDF-1.7"));
  try {
    const start = nativeInputs.length;
    const result = await importSelectedImages("files", importControl);
    expect(result).toMatchObject({ outcome: "summary", text: "1 page imported." });
    const batch = await getBatch();
    const page = batch?.pages[0];
    if (!batch || !page) throw new Error("No PDF page.");
    expect(page).toMatchObject({ filter: "original", noOutlineFound: false });
    expect(result).toMatchObject({ review: { pageId: page.id } });
    await rotatePage(batch.documentId, page.id);
    expect(nativeInputs.slice(start)).toEqual([jpeg("drawn"), jpeg("drawn")]);
    expect(previewEdges.slice(-2)).toEqual([16_000_000, 16_000_000]);
    expect(disk.get(uri)).toEqual(bytesOf("%PDF-1.7"));
    expect(new FakeDirectory("cache/work").exists).toBe(false);
  } finally {
    disk.delete(uri);
    const batch = await getBatch();
    if (batch) await discardCurrentBatch(batch.documentId);
  }
});

test("do not move or delete a provider URI from the photo picker", async () => {
  const saved = picked.assets;
  const uri = "content://provider/photo";
  picked.assets = [{ uri }];
  disk.set(uri, jpeg("provider"));
  try {
    expect(await importSelectedImages("photos", importControl)).toMatchObject({ outcome: "added" });
    expect(disk.get(uri)).toEqual(jpeg("provider"));
    expect(new FakeDirectory("cache/work").exists).toBe(false);
  } finally {
    picked.assets = saved;
    disk.delete(uri);
    const batch = await getBatch();
    if (batch) await discardCurrentBatch(batch.documentId);
  }
});

test("Delete originals after Save. Count encrypted bytes and keep files with no row.", async () => {
  const before = await originalsSpace();
  const { documentId, pageIds } = await batchOf(1);
  const orphan = "document/pages/original-unused";
  disk.set(orphan, bytesOf("unused"));
  try {
    expect(await originalsSpace()).toBe(before);
    const original = `document/pages/${(await pageRows(documentId))[0]?.original_file}`;
    const size = disk.get(original)?.byteLength;
    if (!size) throw new Error("The original file is missing.");
    const [, result] = await Promise.all([saveCurrentBatch(documentId), deleteOriginals()]);
    expect(result).toEqual({ bytes: before + size });
    expect(await originalsSpace()).toBe(0);
    expect(disk.has(original)).toBe(false);
    expect(disk.has(orphan)).toBe(true);
    expect((await getDocument(documentId))?.pages[0]?.hasOriginal).toBe(false);
    expect(await failure(openDocumentCrop(documentId, pageIds[0] ?? ""))).toContain(
      "no original photo",
    );
  } finally {
    disk.delete(orphan);
  }
});

test("Delete the document after Save. Remove the files and the two cache entries.", async () => {
  const { documentId } = await batchOf(1);
  const rows = await pageRows(documentId);
  const name = rows[0]?.image_file ?? "";
  await getPageImage(name);
  await getThumbnail(name + ".thumbnail");
  await Promise.all([saveCurrentBatch(documentId), deleteDocument(documentId)]);
  expect(await getDocument(documentId)).toBeNull();
  expect(filesOf(rows).filter((path) => disk.has(path))).toEqual([]);
  expect(await failure(getPageImage(name))).toContain("No file");
  expect(await failure(getThumbnail(name + ".thumbnail"))).toContain("No file");
});
