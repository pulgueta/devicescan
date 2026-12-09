import { describe, expect, test } from "bun:test";

import { bunSqlDatabase } from "@/shared/test-support/bun-sql-database";

import type { CheckDatabase, StorageCheckDeps } from "./storage-check";
import { runStorageCheck } from "./storage-check";

const KEY = "ab".repeat(32);

// bun:sqlite has FTS5 but no SQLCipher. Thus this stand-in shows the result for a plain database.
const plainDatabase = bunSqlDatabase;

function deps(overrides: Partial<StorageCheckDeps> = {}): StorageCheckDeps & { removed: number } {
  const result = {
    removed: 0,
    open: async (key: string) => {
      if (key !== KEY) throw new Error("file is not a database");
      return plainDatabase();
    },
    fileHeader: async () => new TextEncoder().encode("SQLite format 3\0"),
    remove: async () => {
      result.removed += 1;
    },
    checkSchema: async () => ({ pass: true, value: "Version 1" }),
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
      ["Refuses a wrong key", true],
      ["File is not plain SQLite", false],
    ]);
    expect(items[0]?.value).toBe("No cipher version");
    expect(items[2]?.value).toBe("100 rows in 0 ms");
    expect(items[5]?.value).toBe("53 51 4c 69 74 65 20 66 6f 72 6d 61 74 20 33 00");
    expect(check.removed).toBe(2);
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

    expect(items[4]).toEqual({ label: "Refuses a wrong key", pass: false, value: "Opened" });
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

    expect(items[4]).toEqual({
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

    expect(withEncryptedFile[5]?.pass).toBe(true);
    expect(withEmptyFile[5]?.pass).toBe(false);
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
    ]);
  });
});
