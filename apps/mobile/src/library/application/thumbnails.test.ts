import { describe, expect, test } from "bun:test";

import { createThumbnailCache } from "./thumbnails";

const bytesOf = (name: string) => new TextEncoder().encode(name);

function fakePageFiles() {
  const reads: string[] = [];
  const failing = new Set<string>();
  return {
    reads,
    failing,
    read: async (name: string) => {
      reads.push(name);
      if (failing.has(name)) throw new Error(`Cannot read ${name}.`);
      return bytesOf(name);
    },
  };
}

const toDataUri = (bytes: Uint8Array) =>
  `data:image/jpeg;base64,${new TextDecoder().decode(bytes)}`;

describe("createThumbnailCache", () => {
  test("gives the decrypted thumbnail as a data URI", async () => {
    const pageFiles = fakePageFiles();
    const cache = createThumbnailCache({ pageFiles, toDataUri, capacity: 3 });

    expect(await cache.get("a.thumbnail")).toBe("data:image/jpeg;base64,a.thumbnail");
  });

  test("decrypts a thumbnail one time for many requests", async () => {
    const pageFiles = fakePageFiles();
    const cache = createThumbnailCache({ pageFiles, toDataUri, capacity: 3 });

    // Two requests at the same time, then one after them.
    await Promise.all([cache.get("a"), cache.get("a")]);
    await cache.get("a");

    expect(pageFiles.reads).toEqual(["a"]);
  });

  test("keeps only the most recently used thumbnails", async () => {
    const pageFiles = fakePageFiles();
    const cache = createThumbnailCache({ pageFiles, toDataUri, capacity: 2 });

    await cache.get("a");
    await cache.get("b");
    await cache.get("a"); // "a" is now more recent than "b".
    await cache.get("c"); // The cache is full: "b" goes.
    await cache.get("a");
    await cache.get("b");

    expect(pageFiles.reads).toEqual(["a", "b", "c", "b"]);
  });

  test("does not keep a failed read, so that the next request tries again", async () => {
    const pageFiles = fakePageFiles();
    pageFiles.failing.add("a");
    const cache = createThumbnailCache({ pageFiles, toDataUri, capacity: 2 });

    expect(await cache.get("a").then(() => "no error", String)).toBe("Error: Cannot read a.");
    pageFiles.failing.delete("a");

    expect(await cache.get("a")).toBe("data:image/jpeg;base64,a");
    expect(pageFiles.reads).toEqual(["a", "a"]);
  });
});
