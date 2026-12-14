import type { SqlDatabase, SqlStatements } from "../application/sql-database";
import { inQueue, inTransaction } from "./sql-transaction";

/**
 * The migrations of the app database. Item N makes schema version N + 1. Do not change an item
 * after a release: add a new item. `PRAGMA user_version` holds the schema version of a database.
 *
 * Rules of the schema:
 * - Times are integers in milliseconds, UTC. Ids are text.
 * - A list of names, for example the filters, has no CHECK constraint, because SQLite cannot
 *   change a constraint without a copy of the table.
 * - `document_events` is append-only (docs/proposals/routing-slip-event-log.md). Two triggers
 *   refuse an update and a delete. The delete of a document deletes its events (cascade).
 *   `INSERT OR REPLACE` fires the delete trigger only with `PRAGMA recursive_triggers = ON`.
 * - Each column with JSON has a `json_valid` CHECK constraint.
 * - `documents.route_id` is the route of the last `exported` event. The export writes the event and
 *   this column in one transaction. A route that a document holds cannot be deleted.
 * - `documents.is_draft` is 1 for the open batch of the scan screen (version 2). At most one draft
 *   exists (a partial unique index). A draft has no events, and the Library does not show it.
 *   `pages.quality` holds the warning or the decision to keep a draft page. NULL means no warning.
 *   `pages.source` is "camera" or "import" for a page of a batch, and NULL for an older page.
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE routes (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    short_name TEXT NOT NULL,
    full_name TEXT NOT NULL,
    host TEXT NOT NULL
  ) STRICT;

  CREATE TABLE documents (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    doc_type TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    route_id TEXT REFERENCES routes (id) ON DELETE RESTRICT
  ) STRICT;

  CREATE TABLE pages (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    image_file TEXT NOT NULL,
    original_file TEXT,
    filter TEXT NOT NULL,
    filter_intensity REAL NOT NULL CHECK (filter_intensity BETWEEN 0 AND 1),
    remove_shadows INTEGER NOT NULL CHECK (remove_shadows IN (0, 1)),
    crop_quad TEXT NOT NULL CHECK (json_valid(crop_quad)),
    rotation INTEGER NOT NULL CHECK (rotation IN (0, 90, 180, 270)),
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    UNIQUE (document_id, position)
  ) STRICT;

  CREATE TABLE document_events (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    document_id TEXT NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    occurred_at INTEGER NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  ) STRICT;

  CREATE INDEX document_events_by_document ON document_events (document_id, occurred_at);

  CREATE TRIGGER document_events_no_update BEFORE UPDATE ON document_events
  BEGIN
    SELECT RAISE(ABORT, 'The event log is append-only.');
  END;

  -- During the cascade delete of a document, the document row is already gone.
  CREATE TRIGGER document_events_no_delete BEFORE DELETE ON document_events
  WHEN EXISTS (SELECT 1 FROM documents WHERE id = OLD.document_id)
  BEGIN
    SELECT RAISE(ABORT, 'The event log is append-only.');
  END;

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;
  `,
  `
  ALTER TABLE documents ADD COLUMN is_draft INTEGER NOT NULL DEFAULT 0 CHECK (is_draft IN (0, 1));

  CREATE UNIQUE INDEX documents_one_draft ON documents (is_draft) WHERE is_draft = 1;

  ALTER TABLE pages ADD COLUMN source TEXT;
  `,
  `
  INSERT INTO routes (id, kind, short_name, full_name, host) VALUES
    ('share-sheet', 'share', 'Share sheet', 'share sheet', ''),
    ('folder', 'folder', 'Folder', 'folder', '');
  `,
  `
  ALTER TABLE pages ADD COLUMN quality TEXT;
  `,
];

async function schemaVersion(db: SqlStatements): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version", []);
  return row?.user_version ?? 0;
}

/**
 * Prepares a connection to the app database and gives its schema version. Call it once after each
 * open. It turns on recursive triggers, and applies each migration that the database does not
 * have, each in its own transaction. Fails when the database is from a newer version of the app.
 *
 * Foreign keys are off while the migrations run, so that a migration can make a table again (copy,
 * drop, rename) without a cascade delete. The rename checks the full schema, thus such a migration
 * must drop each trigger that names the table and make it again after the rename (for example
 * `document_events_no_delete` for `documents`). Before its version changes, a migration must leave
 * no broken reference. Foreign keys are on again at the end, also when a migration fails.
 */
export async function migrate(
  db: SqlDatabase,
  migrations: readonly string[] = MIGRATIONS,
): Promise<number> {
  // SQLite ignores `foreign_keys` in a transaction. The queue runs these statements outside one.
  await inQueue(db, (connection) =>
    connection.execAsync("PRAGMA foreign_keys = OFF; PRAGMA recursive_triggers = ON"),
  );

  try {
    const current = await inQueue(db, schemaVersion);
    if (current > migrations.length) {
      throw new Error(
        `The database has schema version ${current}. This version of the app knows only versions up to ${migrations.length}.`,
      );
    }

    // Each migration must wait for the migration before it.
    await migrations.slice(current).reduce(async (previous, sql, index) => {
      await previous;
      const version = current + index + 1;
      try {
        await inTransaction(db, async (tx) => {
          // Another call of migrate() on this connection can have applied this migration.
          if ((await schemaVersion(tx)) >= version) return;
          await tx.execAsync(sql);
          const broken = await tx.getAllAsync("PRAGMA foreign_key_check", []);
          if (broken.length > 0) {
            throw new Error(`The migration leaves ${broken.length} broken references.`);
          }
          // PRAGMA does not accept bound parameters. `version` is an integer from this code.
          await tx.execAsync(`PRAGMA user_version = ${version}`);
        });
      } catch (error) {
        throw new Error(`Migration ${version} failed.`, { cause: error });
      }
    }, Promise.resolve());

    return await inQueue(db, schemaVersion);
  } finally {
    await inQueue(db, (connection) => connection.execAsync("PRAGMA foreign_keys = ON"));
  }
}
