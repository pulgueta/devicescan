import { describe, expect, test } from "bun:test";

import type { PageFiles } from "@/library/application/ports";
import type { CipherPrimitives, RandomBytes } from "@/security/application/ports";
import { bunSqlDatabase } from "@/shared/test-support/bun-sql-database";
import {
  nodeCipherPrimitives,
  nodeRandomBytes,
} from "@/shared/test-support/node-cipher-primitives";

import { createPageCipher } from "./page-cipher";
import type { CheckDatabase, StorageCheckDeps } from "./storage-check";
import { runStorageCheck } from "./storage-check";

const KEY = "ab".repeat(32);
const BACKUP_ITEM = "Library folders are excluded from the iOS backup";

// bun:sqlite has FTS5 but no SQLCipher. Thus this stand-in shows the result for a plain database.
const plainDatabase = bunSqlDatabase;

// Page files in memory, encrypted with the real cipher. As in the app, a write refuses a name that
// has a file.
function memoryPageFiles(randomBytes: RandomBytes = nodeRandomBytes) {
  const files = new Map<string, Uint8Array>();
  const pageFiles = (key: string): PageFiles => {
    const cipher = createPageCipher({
      primitives: nodeCipherPrimitives,
      randomBytes,
      dataKey: async () => key,
    });
    return {
      write: async (name, bytes) => {
        if (files.has(name)) throw new Error(`The page file "${name}" exists.`);
        files.set(name, await cipher.encrypt(bytes));
      },
      read: async (name) => cipher.decrypt(files.get(name) ?? new Uint8Array()),
      remove: async (name) => {
        files.delete(name);
      },
      removeTemporaryFiles: async () => 0,
    };
  };
  return {
    files,
    pageFiles,
    pageFileOnDisk: async (name: string) => files.get(name) ?? new Uint8Array(),
  };
}

// The same bytes for each nonce.
const zeros: RandomBytes = async (count) => new Uint8Array(count);

// Page files that keep the plain bytes after `header` and ignore the key. `header` gives a new
// nonce for each file.
function plainPageFiles(
  header: () => Uint8Array = () => new Uint8Array(),
): Pick<StorageCheckDeps, "pageFiles" | "pageFileOnDisk"> {
  const files = new Map<string, Uint8Array>();
  const store: PageFiles = {
    write: async (name, bytes) => {
      const start = header();
      const file = new Uint8Array(start.length + bytes.length);
      file.set(start);
      file.set(bytes, start.length);
      files.set(name, file);
    },
    read: async (name) => (files.get(name) ?? new Uint8Array()).subarray(header().length),
    remove: async (name) => {
      files.delete(name);
    },
    removeTemporaryFiles: async () => 0,
  };
  return {
    pageFiles: () => store,
    pageFileOnDisk: async (name) => files.get(name) ?? new Uint8Array(),
  };
}

function deps(overrides: Partial<StorageCheckDeps> = {}) {
  return withPages(memoryPageFiles(), overrides);
}

function withPages(
  pages: ReturnType<typeof memoryPageFiles>,
  overrides: Partial<StorageCheckDeps> = {},
): StorageCheckDeps & { removed: number; pageFilesLeft: () => number } {
  const result = {
    removed: 0,
    pageFilesLeft: () => pages.files.size,
    pageFiles: pages.pageFiles,
    pageFileOnDisk: pages.pageFileOnDisk,
    primitives: nodeCipherPrimitives,
    open: async (key: string) => {
      if (key !== KEY) throw new Error("file is not a database");
      return plainDatabase();
    },
    fileHeader: async () => new TextEncoder().encode("SQLite format 3\0"),
    remove: async () => {
      result.removed += 1;
    },
    checkSchema: async () => ({ pass: true, value: "Version 1" }),
    libraryFolders: ["SQLite", "pages"],
    backup: { isExcluded: async () => true },
    now: () => 0,
    ...overrides,
  };
  return result;
}

describe("runStorageCheck", () => {
  test("finds the expected documents, refuses a wrong key and removes its file", async () => {
    const check = deps();

    const items = await runStorageCheck(check, KEY);

    expect(items.map((item) => [item.label, item.pass])).toEqual([
      ["Opens with the key", false],
      ["Makes an FTS5 table", true],
      ["Finds 100 of 1,000 documents", true],
      ["Schema version 1 stores a document, 2 pages and 3 events", true],
      ["Encrypts a 5 MB page file", true],
      ["Refuses a wrong key", true],
      ["File is not plain SQLite", false],
      [BACKUP_ITEM, true],
    ]);
    expect(items[0]?.value).toBe("No cipher version");
    expect(items[2]?.value).toBe("100 rows in 0 ms");
    expect(items[4]?.value).toBe("5 MB written in 0 ms, read in 0 ms");
    expect(items[6]?.value).toBe("53 51 4c 69 74 65 20 66 6f 72 6d 61 74 20 33 00");
    expect(check.removed).toBe(2);
    expect(check.pageFilesLeft()).toBe(0);
  });

  test("gives the write time and the read time of the page file", async () => {
    // The search item reads the clock 2 times. Then the page item reads it before and after the
    // write, and before and after the read.
    const times = [0, 0, 1000, 1120, 2000, 2090];
    const items = await runStorageCheck(deps({ now: () => times.shift() ?? 0 }), KEY);

    expect(items[4]?.value).toBe("5 MB written in 120 ms, read in 90 ms");
  });

  test("fails the page item when the file on disk has the plain bytes", async () => {
    const items = await runStorageCheck(deps(plainPageFiles()), KEY);

    expect(items[4]).toEqual({
      label: "Encrypts a 5 MB page file",
      pass: false,
      // These files have no header. Thus bytes 1 to 12 are the same plain bytes in the 2 files.
      value:
        "5 MB written in 0 ms, read in 0 ms, plain bytes on disk, same nonce in 2 files, wrong key not refused",
    });
  });

  test("fails the page item when the read gives other bytes, and removes the file", async () => {
    const check = deps();
    const items = await runStorageCheck(
      {
        ...check,
        pageFiles: (key) => {
          const store = check.pageFiles(key);
          return { ...store, read: async (name) => (await store.read(name)).subarray(1) };
        },
      },
      KEY,
    );

    expect(items[4]?.pass).toBe(false);
    expect(items[4]?.value).toBe("5 MB written in 0 ms, read in 0 ms, read bytes differ");
    expect(check.pageFilesLeft()).toBe(0);
  });

  test("fails the page item when the plain bytes are on disk after the 13-byte header", async () => {
    let files = 0;
    // A version byte and a nonce that is different for each file, as in the real format.
    const header = () => Uint8Array.from({ length: 13 }, (_, index) => (index === 1 ? files : 1));
    const pages = plainPageFiles(header);
    const items = await runStorageCheck(
      deps({
        ...pages,
        pageFiles: (key) => {
          const store = pages.pageFiles(key);
          return {
            ...store,
            write: async (name, bytes) => {
              files += 1;
              await store.write(name, bytes);
            },
          };
        },
      }),
      KEY,
    );

    expect(items[4]?.value).toBe(
      "5 MB written in 0 ms, read in 0 ms, plain bytes on disk, wrong key not refused",
    );
  });

  test("fails the page item when the library does not give the bytes of the test vector", async () => {
    const wrongTag: CipherPrimitives = {
      ...nodeCipherPrimitives,
      sealAesGcm: (key, nonce, aad, plain) => {
        const sealed = nodeCipherPrimitives.sealAesGcm(key, nonce, aad, plain);
        return { ...sealed, tag: sealed.tag.map((byte) => byte ^ 0x01) };
      },
    };
    const items = await runStorageCheck(deps({ primitives: wrongTag }), KEY);

    expect(items[4]).toEqual({
      label: "Encrypts a 5 MB page file",
      pass: false,
      value: "5 MB written in 0 ms, read in 0 ms, test vector differs",
    });
  });

  test("fails the page item when two files on disk have the same nonce", async () => {
    const pages = memoryPageFiles(zeros);
    const items = await runStorageCheck(withPages(pages), KEY);

    expect(items[4]).toEqual({
      label: "Encrypts a 5 MB page file",
      pass: false,
      value: "5 MB written in 0 ms, read in 0 ms, same nonce in 2 files",
    });
    expect(pages.files.size).toBe(0);
  });

  test("removes the page files of an earlier check before it writes", async () => {
    const pages = memoryPageFiles();
    pages.files.set("storage-check", new Uint8Array(1));
    pages.files.set("storage-check-2", new Uint8Array(1));

    const items = await runStorageCheck(withPages(pages), KEY);

    expect(items[4]?.pass).toBe(true);
    expect(pages.files.size).toBe(0);
  });

  test("keeps the result and adds a clean-up error to it", async () => {
    const check = deps();
    const items = await runStorageCheck(
      {
        ...check,
        pageFiles: (key) => {
          const store = check.pageFiles(key);
          let removes = 0;
          return {
            ...store,
            remove: async (name) => {
              removes += 1;
              // The first 2 removes are before the writes.
              if (removes > 2 && name === "storage-check") throw new Error("The disk is busy.");
              await store.remove(name);
            },
          };
        },
      },
      KEY,
    );

    expect(items[4]).toEqual({
      label: "Encrypts a 5 MB page file",
      pass: true,
      value: "5 MB written in 0 ms, read in 0 ms, clean-up failed: The disk is busy.",
    });
    expect(check.pageFilesLeft()).toBe(1);
  });

  test("removes both page files when a step fails", async () => {
    const check = deps();
    const items = await runStorageCheck(
      {
        ...check,
        pageFiles: (key) => {
          const store = check.pageFiles(key);
          return {
            ...store,
            write: async (name, bytes) => {
              if (name === "storage-check-2") throw new Error("The disk is full.");
              await store.write(name, bytes);
            },
          };
        },
      },
      KEY,
    );

    expect(items[4]).toEqual({
      label: "Encrypts a 5 MB page file",
      pass: false,
      value: "The disk is full.",
    });
    expect(check.pageFilesLeft()).toBe(0);
  });

  test("fails the search when the query takes more than 200 ms", async () => {
    let time = 0;
    const items = await runStorageCheck(deps({ now: () => (time += 250) }), KEY);

    expect(items[2]).toEqual({
      label: "Finds 100 of 1,000 documents",
      pass: false,
      value: "100 rows in 250 ms",
    });
  });

  test("fails the wrong-key item when the wrong key opens the database", async () => {
    const items = await runStorageCheck(deps({ open: async () => plainDatabase() }), KEY);

    expect(items[5]).toEqual({ label: "Refuses a wrong key", pass: false, value: "Opened" });
  });

  test("fails the wrong-key item when the open fails for a different reason", async () => {
    const items = await runStorageCheck(
      deps({
        open: async (key) => {
          if (key !== KEY) {
            throw new Error("Cannot open the database.", {
              cause: new Error("database is locked"),
            });
          }
          return plainDatabase();
        },
      }),
      KEY,
    );

    expect(items[5]).toEqual({
      label: "Refuses a wrong key",
      pass: false,
      value: "database is locked",
    });
  });

  test("passes the file item only for 16 bytes that are not the SQLite header", async () => {
    const encrypted = Uint8Array.from({ length: 16 }, (_, index) => 0xe5 - index);
    const withEncryptedFile = await runStorageCheck(
      deps({ fileHeader: async () => encrypted }),
      KEY,
    );
    const withEmptyFile = await runStorageCheck(
      deps({ fileHeader: async () => new Uint8Array() }),
      KEY,
    );

    expect(withEncryptedFile[6]?.pass).toBe(true);
    expect(withEmptyFile[6]?.pass).toBe(false);
  });

  test("runs the schema item on the open check database and shows its failure", async () => {
    let opened: CheckDatabase | undefined;
    const items = await runStorageCheck(
      deps({
        open: async () => {
          opened = plainDatabase();
          return opened;
        },
        checkSchema: async (db) => {
          expect(db === opened).toBe(true);
          throw new Error("Migration 1 failed.");
        },
      }),
      KEY,
    );

    expect(items[3]).toEqual({
      label: "Schema version 1 stores a document, 2 pages and 3 events",
      pass: false,
      value: "Migration 1 failed.",
    });
  });

  test("stops after the first item when the database does not open", async () => {
    const items = await runStorageCheck(
      deps({
        open: async () => {
          throw new Error("file is not a database");
        },
      }),
      KEY,
    );

    expect(items).toEqual([
      { label: "Opens with the key", pass: false, value: "file is not a database" },
      { label: BACKUP_ITEM, pass: true, value: "2 of 2 folders excluded" },
    ]);
  });

  test("reads back the backup setting of each library folder", async () => {
    const asked: string[] = [];
    const items = await runStorageCheck(
      deps({
        backup: {
          isExcluded: async (folder) => {
            asked.push(folder);
            return true;
          },
        },
      }),
      KEY,
    );

    expect(asked).toEqual(["SQLite", "pages"]);
    expect(items.at(-1)).toEqual({
      label: BACKUP_ITEM,
      pass: true,
      value: "2 of 2 folders excluded",
    });
  });

  test("fails the backup item and names a folder that can go into the backup", async () => {
    const items = await runStorageCheck(
      deps({ backup: { isExcluded: async (folder) => folder !== "pages" } }),
      KEY,
    );

    expect(items.at(-1)).toEqual({
      label: BACKUP_ITEM,
      pass: false,
      value: "1 of 2 folders excluded. Not excluded: pages",
    });
  });

  test("says on Android that the app config turns off the system backup", async () => {
    const items = await runStorageCheck(
      deps({ backup: { isExcluded: async () => "not-applicable" } }),
      KEY,
    );

    expect(items.at(-1)).toEqual({
      label: BACKUP_ITEM,
      pass: true,
      value: "Not on Android. The app config turns off the system backup of the app.",
    });
  });

  test("fails the backup item when the setting does not read", async () => {
    const items = await runStorageCheck(
      deps({
        backup: {
          isExcluded: async () => {
            throw new Error("The folder is not there.");
          },
        },
      }),
      KEY,
    );

    expect(items.at(-1)).toEqual({
      label: BACKUP_ITEM,
      pass: false,
      value: "The folder is not there.",
    });
  });
});
