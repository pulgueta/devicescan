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
  test("makes schema version 1 in an empty database", async () => {
    const db = bunSqlDatabase();

    expect(await migrate(db)).toBe(1);

    expect(await userVersion(db)).toBe(1);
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

    expect(await migrate(db)).toBe(1);

    expect(await db.getAllAsync("SELECT key, value FROM settings", [])).toEqual([
      { key: "theme", value: "dark" },
    ]);
  });

  test("refuses a database from a newer version of the app", async () => {
    const db = bunSqlDatabase();
    await db.execAsync("PRAGMA user_version = 2");

    const error = await migrate(db).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain(
      "The database has schema version 2. This version of the app knows only versions up to 1.",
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

    // The SQLite procedure for a change that ALTER TABLE cannot do: copy, drop, rename.
    expect(
      await migrate(db, [
        ...MIGRATIONS,
        `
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
        `,
      ]),
    ).toBe(2);

    expect(await db.getAllAsync("SELECT id FROM pages", [])).toEqual([{ id: "p1" }]);
    expect(await db.getAllAsync("SELECT kind FROM document_events", [])).toEqual([
      { kind: "captured" },
    ]);
    expect(await db.getFirstAsync("PRAGMA foreign_keys", [])).toEqual({ foreign_keys: 1 });
  });

  test("rolls back a migration that leaves a broken reference", async () => {
    const db = bunSqlDatabase();
    await migrate(db);
    await db.execAsync(SAMPLE_ROWS);

    const error = await migrate(db, [
      ...MIGRATIONS,
      "CREATE TABLE b (id INTEGER); UPDATE pages SET document_id = 'missing'",
    ]).catch((caught: unknown) => caught);

    expect(String(error)).toContain("Migration 2 failed");
    expect(error instanceof Error && String(error.cause)).toContain("broken references");
    expect(await userVersion(db)).toBe(1);
    expect(await db.getAllAsync("SELECT document_id FROM pages", [])).toEqual([
      { document_id: "d1" },
    ]);
    expect(await tableNames(db)).not.toContain("b");
    expect(await db.getFirstAsync("PRAGMA foreign_keys", [])).toEqual({ foreign_keys: 1 });
  });

  test("completes two calls at the same time on one connection", async () => {
    const db = bunSqlDatabase();

    expect(await Promise.all([migrate(db), migrate(db)])).toEqual([1, 1]);

    expect(await userVersion(db)).toBe(1);
  });

  test("has one migration for schema version 1", () => {
    expect(MIGRATIONS).toHaveLength(1);
  });
});
