import { describe, expect, test } from "bun:test";

import { bunSqlDatabase } from "../test-support/bun-sql-database";
import { MIGRATIONS, migrate } from "./migrations";

async function tableNames(db: ReturnType<typeof bunSqlDatabase>) {
  const rows = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    [],
  );
  return rows.map((row) => row.name);
}

async function userVersion(db: ReturnType<typeof bunSqlDatabase>) {
  const row = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version", []);
  return row?.user_version;
}

// One document with one page and one event, in schema version 1.
const SAMPLE_ROWS = `
  INSERT INTO documents (id, title, doc_type, created_at) VALUES ('d1', 'Bill', 'receipt', 1);
  INSERT INTO pages (id, document_id, position, image_file, original_file, filter,
    filter_intensity, remove_shadows, crop_quad, rotation, width, height)
  VALUES ('p1', 'd1', 0, 'p1.page', NULL, 'auto', 1, 1, '{}', 0, 10, 10);
  INSERT INTO document_events (document_id, kind, occurred_at, payload_json)
  VALUES ('d1', 'captured', 1, '{"pageCount":1}');
`;

describe("migrate", () => {
  test("makes schema version 4 in an empty database", async () => {
    const db = bunSqlDatabase();

    expect(await migrate(db)).toBe(4);

    expect(await userVersion(db)).toBe(4);
    expect(await tableNames(db)).toEqual([
      "document_events",
      "documents",
      "pages",
      "routes",
      "settings",
    ]);
  });

  test("turns on foreign keys for the connection", async () => {
    const db = bunSqlDatabase();

    await migrate(db);

    expect(await db.getFirstAsync("PRAGMA foreign_keys", [])).toEqual({ foreign_keys: 1 });
  });

  test("does nothing in a database that has the current version", async () => {
    const db = bunSqlDatabase();
    await migrate(db);
    await db.runAsync("INSERT INTO settings (key, value) VALUES (?, ?)", ["theme", "dark"]);

    expect(await migrate(db)).toBe(4);

    expect(await db.getAllAsync("SELECT key, value FROM settings", [])).toEqual([
      { key: "theme", value: "dark" },
    ]);
  });

  test("refuses a database from a newer version of the app", async () => {
    const db = bunSqlDatabase();
    await db.execAsync("PRAGMA user_version = 5");

    const error = await migrate(db).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain(
      "The database has schema version 5. This version of the app knows only versions up to 4.",
    );
    expect(await tableNames(db)).toEqual([]);
  });

  test("applies only the migrations after the current version, each in order", async () => {
    const db = bunSqlDatabase();
    await migrate(db, ["CREATE TABLE a (id INTEGER)"]);

    expect(await migrate(db, ["CREATE TABLE a (id INTEGER)", "CREATE TABLE b (id INTEGER)"])).toBe(
      2,
    );

    expect(await tableNames(db)).toEqual(["a", "b"]);
  });

  test("rolls back a migration that fails, with its version", async () => {
    const db = bunSqlDatabase();

    const error = await migrate(db, [
      "CREATE TABLE a (id INTEGER)",
      "CREATE TABLE b (id INTEGER); INSERT INTO missing VALUES (1)",
    ]).catch((caught: unknown) => caught);

    expect(String(error)).toContain("Migration 2 failed");
    expect(await userVersion(db)).toBe(1);
    expect(await tableNames(db)).toEqual(["a"]);
  });

  test("turns on recursive triggers for the connection", async () => {
    const db = bunSqlDatabase();

    await migrate(db);

    expect(await db.getFirstAsync("PRAGMA recursive_triggers", [])).toEqual({
      recursive_triggers: 1,
    });
  });

  test("keeps the pages and the events when a later migration makes the documents table again", async () => {
    const db = bunSqlDatabase();
    await migrate(db);
    await db.execAsync(SAMPLE_ROWS);

    // The SQLite procedure for a change that ALTER TABLE cannot do: copy, drop, rename. The rename
    // checks the full schema (SQLite 3.26 and later, also SQLCipher on the phone), thus a trigger
    // that names `documents` must be dropped first and made again after the rename.
    expect(
      await migrate(db, [
        ...MIGRATIONS,
        `
        DROP TRIGGER document_events_no_delete;
        CREATE TABLE documents_new (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          doc_type TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          route_id TEXT REFERENCES routes (id) ON DELETE RESTRICT
        ) STRICT;
        INSERT INTO documents_new SELECT id, title, doc_type, created_at, route_id FROM documents;
        DROP TABLE documents;
        ALTER TABLE documents_new RENAME TO documents;
        CREATE TRIGGER document_events_no_delete BEFORE DELETE ON document_events
        WHEN EXISTS (SELECT 1 FROM documents WHERE id = OLD.document_id)
        BEGIN
          SELECT RAISE(ABORT, 'The event log is append-only.');
        END;
        `,
      ]),
    ).toBe(MIGRATIONS.length + 1);

    expect(await db.getAllAsync("SELECT id FROM pages", [])).toEqual([{ id: "p1" }]);
    expect(await db.getAllAsync("SELECT kind FROM document_events", [])).toEqual([
      { kind: "captured" },
    ]);
    expect(await db.getFirstAsync("PRAGMA foreign_keys", [])).toEqual({ foreign_keys: 1 });
    const deleteError = await db
      .execAsync("DELETE FROM document_events")
      .catch((caught: unknown) => caught);
    expect(String(deleteError)).toContain("The event log is append-only.");
  });

  test("rolls back a migration that leaves a broken reference", async () => {
    const db = bunSqlDatabase();
    await migrate(db);
    await db.execAsync(SAMPLE_ROWS);

    const error = await migrate(db, [
      ...MIGRATIONS,
      "CREATE TABLE b (id INTEGER); UPDATE pages SET document_id = 'missing'",
    ]).catch((caught: unknown) => caught);

    expect(String(error)).toContain(`Migration ${MIGRATIONS.length + 1} failed`);
    expect(error instanceof Error && String(error.cause)).toContain("broken references");
    expect(await userVersion(db)).toBe(4);
    expect(await db.getAllAsync("SELECT document_id FROM pages", [])).toEqual([
      { document_id: "d1" },
    ]);
    expect(await tableNames(db)).not.toContain("b");
    expect(await db.getFirstAsync("PRAGMA foreign_keys", [])).toEqual({ foreign_keys: 1 });
  });

  test("completes two calls at the same time on one connection", async () => {
    const db = bunSqlDatabase();

    expect(await Promise.all([migrate(db), migrate(db)])).toEqual([4, 4]);

    expect(await userVersion(db)).toBe(4);
  });

  test("has one migration for each schema version", () => {
    expect(MIGRATIONS).toHaveLength(4);
  });
});

describe("migration 2: the draft document of an open batch", () => {
  test("keeps the rows of version 1: a document is not a draft and a page has no source", async () => {
    const db = bunSqlDatabase();
    await migrate(db, MIGRATIONS.slice(0, 1));
    await db.execAsync(SAMPLE_ROWS);

    expect(await migrate(db, MIGRATIONS.slice(0, 2))).toBe(2);

    expect(await db.getAllAsync("SELECT id, is_draft FROM documents", [])).toEqual([
      { id: "d1", is_draft: 0 },
    ]);
    expect(await db.getAllAsync("SELECT id, source FROM pages", [])).toEqual([
      { id: "p1", source: null },
    ]);
  });

  test("permits only one draft document", async () => {
    const db = bunSqlDatabase();
    await migrate(db);
    const insert = (id: string, isDraft: number) =>
      db.runAsync(
        "INSERT INTO documents (id, title, doc_type, created_at, is_draft) VALUES (?, 'Scan', 'other', 1, ?)",
        [id, isDraft],
      );
    await insert("saved-1", 0);
    await insert("saved-2", 0);
    await insert("draft-1", 1);

    expect(String(await insert("draft-2", 1).catch((caught: unknown) => caught))).toContain(
      "UNIQUE constraint failed",
    );
    expect(String(await insert("other", 2).catch((caught: unknown) => caught))).toContain(
      "CHECK constraint failed",
    );
  });
});

test("migration 3 adds the fixed routes and keeps the document, page and event of version 2", async () => {
  const db = bunSqlDatabase();
  await migrate(db, MIGRATIONS.slice(0, 2));
  await db.execAsync(SAMPLE_ROWS);

  expect(await migrate(db, MIGRATIONS.slice(0, 3))).toBe(3);
  expect(await userVersion(db)).toBe(3);
  expect(await db.getAllAsync("SELECT * FROM routes ORDER BY id", [])).toEqual([
    { id: "folder", kind: "folder", short_name: "Folder", full_name: "folder", host: "" },
    {
      id: "share-sheet",
      kind: "share",
      short_name: "Share sheet",
      full_name: "share sheet",
      host: "",
    },
  ]);
  expect(
    await db.getAllAsync(
      `SELECT d.id, d.route_id, p.id AS page, e.kind FROM documents d
     JOIN pages p ON p.document_id = d.id JOIN document_events e ON e.document_id = d.id`,
      [],
    ),
  ).toEqual([{ id: "d1", route_id: null, page: "p1", kind: "captured" }]);
});

test("migration 4 keeps the pages of version 3 without a quality warning", async () => {
  const db = bunSqlDatabase();
  await migrate(db, MIGRATIONS.slice(0, 3));
  await db.execAsync(SAMPLE_ROWS);

  expect(await migrate(db)).toBe(4);
  expect(await db.getAllAsync("SELECT id, quality, crop_quad FROM pages", [])).toEqual([
    { id: "p1", quality: null, crop_quad: "{}" },
  ]);
});
