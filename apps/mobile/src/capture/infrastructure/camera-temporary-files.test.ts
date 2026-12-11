import { beforeEach, describe, expect, mock, test } from "bun:test";

// expo-file-system is a native module. This fake keeps the files by path. A path is the folder
// names and the file name, joined with "/". The document folder of the app is "app/Documents" and
// the cache folder is "app/cache".
const disk = new Set<string>();
const join = (parts: unknown[]) =>
  parts
    .map((part) =>
      typeof part === "object" && part !== null && "uri" in part ? String(part.uri) : String(part),
    )
    .join("/");

class FakeDirectory {
  readonly uri: string;
  constructor(...parts: unknown[]) {
    this.uri = join(parts);
  }
  get exists() {
    return [...disk].some((path) => path.startsWith(`${this.uri}/`));
  }
  get parentDirectory() {
    return new FakeDirectory(this.uri.slice(0, this.uri.lastIndexOf("/")));
  }
  list() {
    // Only the items directly in the folder, as in expo-file-system.
    const names = new Set(
      [...disk]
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
  readonly uri: string;
  constructor(...parts: unknown[]) {
    this.uri = join(parts);
  }
  get name() {
    return this.uri.slice(this.uri.lastIndexOf("/") + 1);
  }
  delete() {
    disk.delete(this.uri);
  }
}

void mock.module("expo-file-system", () => ({
  Directory: FakeDirectory,
  File: FakeFile,
  Paths: { cache: new FakeDirectory("app/cache"), document: new FakeDirectory("app/Documents") },
}));

const { cameraTemporaryFiles } = await import("./camera-temporary-files");

const UUID = "0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9";

beforeEach(() => {
  disk.clear();
});

describe("cameraTemporaryFiles.empty on iOS", () => {
  test("removes the photo files of the camera in the tmp folder of the app", async () => {
    disk.add(`app/tmp/${UUID}.jpeg`);
    disk.add(`app/tmp/${UUID.toLowerCase()}.heic`);

    await cameraTemporaryFiles.empty("ios");

    expect([...disk]).toEqual([]);
  });

  test("keeps the other files in the tmp folder and the photos of the cache folder", async () => {
    const kept = [
      "app/tmp/notes.txt",
      `app/tmp/${UUID}.txt`,
      `app/tmp/folder/${UUID}.jpeg`,
      `app/cache/${UUID}.jpeg`,
      "app/cache/VisionCamera_123.jpg",
    ];
    for (const path of kept) disk.add(path);

    await cameraTemporaryFiles.empty("ios");

    expect([...disk]).toEqual(kept);
  });

  test("does nothing when the tmp folder does not exist", async () => {
    await cameraTemporaryFiles.empty("ios");

    expect([...disk]).toEqual([]);
  });
});

describe("cameraTemporaryFiles.empty on Android", () => {
  test("removes the photo files of the camera in the cache folder of the app", async () => {
    disk.add("app/cache/VisionCamera_8812736451237.jpg");
    disk.add("app/cache/VisionCamera_1.heic");

    await cameraTemporaryFiles.empty("android");

    expect([...disk]).toEqual([]);
  });

  test("keeps the work folder, the picker folder and the other files of the cache folder", async () => {
    const kept = [
      "app/cache/work/VisionCamera_1.jpg",
      "app/cache/ImagePicker/photo.jpg",
      "app/cache/VisionCamera_notes.txt",
      "app/cache/photo.jpg",
      `app/tmp/${UUID}.jpeg`,
    ];
    for (const path of kept) disk.add(path);

    await cameraTemporaryFiles.empty("android");

    expect([...disk]).toEqual(kept);
  });
});
