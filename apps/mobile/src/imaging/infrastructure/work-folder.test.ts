import { beforeEach, describe, expect, mock, test } from "bun:test";

// expo-file-system is a native module. This fake keeps the files by path. A path is the folder
// names and the file name, joined with "/". The cache folder of the app is "app/cache".
const disk = new Map<string, Uint8Array>();
const created: string[] = [];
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
    return [...disk.keys()].some((path) => path.startsWith(`${this.uri}/`));
  }
  create(options: { intermediates?: boolean; idempotent?: boolean }) {
    if (options.intermediates && options.idempotent) created.push(this.uri);
  }
  delete() {
    for (const path of disk.keys()) if (path.startsWith(`${this.uri}/`)) disk.delete(path);
  }
}

class FakeFile {
  readonly uri: string;
  constructor(...parts: unknown[]) {
    this.uri = join(parts);
  }
  get exists() {
    return disk.has(this.uri);
  }
  async write(bytes: Uint8Array) {
    if (!created.some((folder) => this.uri.startsWith(`${folder}/`))) {
      throw new Error(`The folder of ${this.uri} does not exist.`);
    }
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
}

void mock.module("expo-file-system", () => ({
  Directory: FakeDirectory,
  File: FakeFile,
  Paths: { cache: new FakeDirectory("app/cache") },
}));

const { workFolder } = await import("./work-folder");

const bytesOf = (text: string) => new TextEncoder().encode(text);

beforeEach(() => {
  disk.clear();
  created.length = 0;
});

describe("workFolder.write", () => {
  test("makes the work folder and writes the plain file in it", async () => {
    await workFolder.write("job-original", bytesOf("photo"));

    expect([...disk.keys()]).toEqual(["app/cache/work/job-original"]);
    expect(new TextDecoder().decode(await workFolder.read("job-original"))).toBe("photo");
  });

  test("writes a file that the clean-up at the app start and `remove` remove", async () => {
    await workFolder.write("a", bytesOf("photo"));
    await workFolder.write("b", bytesOf("photo"));

    await workFolder.remove("a");
    expect([...disk.keys()]).toEqual(["app/cache/work/b"]);

    await workFolder.empty();
    expect([...disk.keys()]).toEqual([]);
  });
});
