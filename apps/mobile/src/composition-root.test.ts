import { describe, expect, mock, setSystemTime, test } from "bun:test";

import { formatDayMonth, formatScanTitle } from "./library/application/format";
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
// The corners argument of each call to the native `process`.
const nativeCorners: unknown[] = [];
const bytesOf = (text: string) => new TextEncoder().encode(text);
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
  list() {
    return [...disk.keys()]
      .filter((path) => path.startsWith(`${this.uri}/`))
      .map((path) => ({ name: path.slice(this.uri.length + 1) }));
  }
}

class FakeFile {
  readonly uri: string;
  constructor(...parts: unknown[]) {
    this.uri = pathOf(parts);
  }
  get exists() {
    return disk.has(this.uri);
  }
  async write(bytes: Uint8Array) {
    disk.set(this.uri, bytes);
  }
  async bytes() {
    const bytes = disk.get(this.uri);
    if (bytes === undefined) throw new Error(`No file ${this.uri}.`);
    return bytes;
  }
  delete() {
    disk.delete(this.uri);
  }
  moveSync(target: FakeFile) {
    if (moves.fail) throw new Error("The move failed.");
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
  getImagePipeline: () => ({
    process: async (_input: string, corners: unknown, output: string) => {
      nativeCorners.push(corners);
      disk.set(output, bytesOf("page"));
      // With no corners from the caller and no outline: Nitro gives no corners property. With
      // corners from the caller: Nitro gives no detect property.
      const detect = corners === undefined ? { detect: { confidence: 0.2, detectMs: 1 } } : {};
      return { width: 4032, height: 3024, sourceWidth: 4032, sourceHeight: 3024, ...detect };
    },
    resize: async (_input: string, output: string) => {
      disk.set(output, bytesOf("thumbnail"));
      return { width: 400, height: 300, totalMs: 1 };
    },
  }),
}));
const picked = { canceled: false, assets: [{ uri: "cache/ImagePicker/photo.jpg" }] };
void mock.module("expo-image-picker", () => ({
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: "compatible" },
  launchImageLibraryAsync: async () => {
    disk.set("cache/ImagePicker/photo.jpg", bytesOf("photo"));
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

// Files that a crash left: a temporary page file, a plain work file and a copy of the picker.
disk.set("document/pages/.page-x.0011223344556677.tmp", bytesOf("left"));
disk.set("cache/work/left-page.jpg", bytesOf("left"));
disk.set("cache/ImagePicker/left-photo.jpg", bytesOf("left"));

const {
  getDocument,
  getPageImage,
  getScanDestination,
  getThumbnail,
  importPhotoFromLibrary,
  listRows,
  startApp,
} = await import("./composition-root");
const { nitroImagePipeline } = await import("./imaging/infrastructure/nitro-image-pipeline");

const now = new Date("2026-12-09T13:02:00Z");
setSystemTime(now);
// The app uses the zone of the computer that runs the tests.
const localOffset = (instant: Date) => -instant.getTimezoneOffset();

const all = { docType: "all", query: "" } as const;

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

  test("imports a photo into a new document with a thumbnail and a routing slip", async () => {
    const result = await importPhotoFromLibrary();
    if (result.outcome !== "imported") throw new Error(`The import failed: ${result.outcome}.`);

    const rows = await listRows(all);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: result.documentId,
      title: formatScanTitle(now, localOffset),
      detail: `1 page · ${formatDayMonth(now, localOffset)}`,
      routeTag: "Phone only",
      leftPhone: false,
    });

    const thumbnail = rows[0]?.thumbnailFile ?? "";
    expect(await getThumbnail(thumbnail)).toBe(`data:image/jpeg;base64,${base64("thumbnail")}`);

    const detail = await getDocument(result.documentId);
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

  test("sends a new scan to Paperless-ngx", async () => {
    expect(await getScanDestination()).toEqual({ lead: "Goes to", emphasis: "your Paperless-ngx" });
  });

  test("gives null corners, not undefined, when the native detector found no outline", async () => {
    // The import records "no outline found" only when the corners are null.
    const run = await nitroImagePipeline.process("photo.jpg", null, "page.jpg");
    disk.delete("page.jpg");

    expect(nativeCorners.at(-1)).toBeUndefined();
    expect(run.detect).toEqual({ corners: null, confidence: 0.2, detectMs: 1 });
  });

  test("gives a null detection, not undefined, when the caller gave the corners", async () => {
    const corners = {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 10, y: 0 },
      bottomRight: { x: 10, y: 10 },
      bottomLeft: { x: 0, y: 10 },
    };

    const run = await nitroImagePipeline.process("photo.jpg", corners, "page.jpg");
    disk.delete("page.jpg");

    expect(nativeCorners.at(-1)).toBe(corners);
    expect(run.detect).toBeNull();
  });

  test("removes the copy of the picker when the move into the work folder fails", async () => {
    moves.fail = true;
    const result = await importPhotoFromLibrary();
    moves.fail = false;

    expect(result).toMatchObject({ outcome: "failed", reason: "other" });
    expect([...disk.keys()].filter((path) => !path.startsWith("document/pages/"))).toEqual([]);
  });
});
