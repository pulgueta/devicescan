import { describe, expect, test } from "bun:test";

import type { PageCipher, RandomBytes } from "@/security/application/ports";
import { nodeRandomBytes } from "@/shared/test-support/node-cipher-primitives";

import type { PageFolder } from "./page-files";
import { createPageFiles } from "./page-files";

// A stand-in cipher: it adds a marker byte and inverts each byte.
const fakeCipher: PageCipher = {
  encrypt: async (plain) => Uint8Array.from([0xee, ...plain.map((byte) => byte ^ 0xff)]),
  decrypt: async (file) => file.subarray(1).map((byte) => byte ^ 0xff),
};

// Gives the bytes 0, 0, ... n for the call n. Thus the temporary names are known.
function counterBytes(): RandomBytes {
  let calls = 0;
  return async (count) => {
    calls += 1;
    return Uint8Array.from({ length: count }, (_, index) => (index === count - 1 ? calls : 0));
  };
}

function memoryFolder() {
  const files = new Map<string, Uint8Array>();
  const operations: string[] = [];
  let failWrites = false;
  const folder: PageFolder = {
    write: async (name, bytes) => {
      operations.push(`write ${name}`);
      if (failWrites) throw new Error("The disk is full.");
      files.set(name, bytes);
    },
    size: async (name) => files.get(name)?.byteLength ?? 0,
    exists: async (name) => {
      operations.push(`exists ${name}`);
      return files.has(name);
    },
    move: async (from, to) => {
      operations.push(`move ${from} ${to}`);
      const bytes = files.get(from);
      if (bytes === undefined) throw new Error(`No file ${from}.`);
      if (files.has(to)) throw new Error(`The file "${to}" exists.`);
      files.delete(from);
      files.set(to, bytes);
    },
    read: async (name) => {
      const bytes = files.get(name);
      if (bytes === undefined) throw new Error(`No file ${name}.`);
      return bytes;
    },
    remove: async (name) => {
      operations.push(`remove ${name}`);
      files.delete(name);
    },
    list: async () => [...files.keys()],
  };
  return {
    folder,
    files,
    operations,
    failNextWrites: () => {
      failWrites = true;
    },
  };
}

function pageFiles(memory: ReturnType<typeof memoryFolder>) {
  return createPageFiles({
    cipher: fakeCipher,
    folder: memory.folder,
    randomBytes: counterBytes(),
  });
}

const bytes = Uint8Array.from([1, 2, 3]);
const failure = (promise: Promise<unknown>) => promise.then(() => "no error", String);

describe("createPageFiles", () => {
  test("writes the encrypted bytes to a temporary file, then moves it to the name", async () => {
    const memory = memoryFolder();
    const pages = pageFiles(memory);

    await pages.write("page-1", bytes);

    expect(memory.operations).toEqual([
      "exists page-1",
      "write .page-1.0000000000000001.tmp",
      "move .page-1.0000000000000001.tmp page-1",
    ]);
    expect([...memory.files.keys()]).toEqual(["page-1"]);
    expect(memory.files.get("page-1")).toEqual(Uint8Array.from([0xee, 0xfe, 0xfd, 0xfc]));
  });

  test("reads and decrypts a file", async () => {
    const memory = memoryFolder();
    const pages = pageFiles(memory);

    await pages.write("page-1", bytes);

    expect(await pages.read("page-1")).toEqual(bytes);
  });

  test("leaves no file and removes the temporary file when a write fails", async () => {
    const memory = memoryFolder();
    const pages = pageFiles(memory);
    memory.failNextWrites();

    expect(await failure(pages.write("page-1", bytes))).toBe("Error: The disk is full.");

    expect(memory.operations).toEqual([
      "exists page-1",
      "write .page-1.0000000000000001.tmp",
      "remove .page-1.0000000000000001.tmp",
    ]);
    expect(memory.files.size).toBe(0);
  });

  test("refuses to write a name that has a file, and does not change that file", async () => {
    const memory = memoryFolder();
    const pages = pageFiles(memory);
    await pages.write("page-1", bytes);
    const before = memory.files.get("page-1");

    expect(await failure(pages.write("page-1", Uint8Array.from([9])))).toBe(
      'Error: The page file "page-1" exists. Write a new version of a page to a new name.',
    );

    expect(memory.operations.slice(3)).toEqual(["exists page-1"]);
    expect([...memory.files.keys()]).toEqual(["page-1"]);
    expect(memory.files.get("page-1")).toBe(before);
    expect(await pages.read("page-1")).toEqual(bytes);
  });

  test("lets one of two concurrent writes of a name succeed, and leaves no temporary file", async () => {
    const memory = memoryFolder();
    const pages = createPageFiles({
      cipher: fakeCipher,
      folder: memory.folder,
      randomBytes: nodeRandomBytes,
    });
    const first = Uint8Array.from([1]);
    const second = Uint8Array.from([2]);

    const results = await Promise.allSettled([
      pages.write("page-1", first),
      pages.write("page-1", second),
    ]);

    expect(results.map((result) => result.status).toSorted()).toEqual(["fulfilled", "rejected"]);
    expect([...memory.files.keys()]).toEqual(["page-1"]);
    expect(await pages.read("page-1")).toEqual(results[0].status === "fulfilled" ? first : second);
  });

  test("removes the temporary files that writes left, and gives their count", async () => {
    const memory = memoryFolder();
    const pages = pageFiles(memory);
    await pages.write("page-1", bytes);
    memory.files.set(".page-2.0000000000000002.tmp", bytes);
    memory.files.set(".page-3.00000000000000ff.tmp", bytes);

    expect(await pages.removeTemporaryFiles()).toBe(2);
    expect([...memory.files.keys()]).toEqual(["page-1"]);
    expect(await pages.removeTemporaryFiles()).toBe(0);
  });

  test("removes a file, and does nothing for a file that does not exist", async () => {
    const memory = memoryFolder();
    const pages = pageFiles(memory);
    await pages.write("page-1", bytes);

    await pages.remove("page-1");
    await pages.remove("page-2");

    expect(memory.files.size).toBe(0);
  });

  test.each(["", ".", "..", "../page", "a/b", "a\\b", "a..b", ".page.tmp", "page 1", "page%2F"])(
    "refuses the name %p",
    async (name) => {
      const memory = memoryFolder();
      const pages = pageFiles(memory);
      const message = `Error: The page file name "${name}" is not valid.`;

      expect(await failure(pages.write(name, bytes))).toStartWith(message);
      expect(await failure(pages.read(name))).toStartWith(message);
      expect(await failure(pages.remove(name))).toStartWith(message);
      expect(memory.operations).toEqual([]);
    },
  );

  test("accepts a name of 200 characters and refuses a name of 201 characters", async () => {
    const memory = memoryFolder();
    const pages = pageFiles(memory);

    await pages.write("a".repeat(200), bytes);

    expect(memory.files.has("a".repeat(200))).toBe(true);
    expect(await failure(pages.write("a".repeat(201), bytes))).toStartWith(
      `Error: The page file name "${"a".repeat(201)}" is not valid.`,
    );
  });

  test("accepts a page id", async () => {
    const memory = memoryFolder();
    const pages = pageFiles(memory);

    await pages.write("3f2b8c1e-9d4a-4e7b-8f00-1a2b3c4d5e6f.jpg", bytes);

    expect(memory.files.has("3f2b8c1e-9d4a-4e7b-8f00-1a2b3c4d5e6f.jpg")).toBe(true);
  });
});

test("The size includes the encrypted file header. A missing file has size zero.", async () => {
  const pages = pageFiles(memoryFolder());
  await pages.write("photo", bytes);
  expect(await pages.size("photo")).toBe(4);
  expect(await pages.size("missing")).toBe(0);
  expect(await failure(pages.size("../photo"))).toContain("not valid");
});
