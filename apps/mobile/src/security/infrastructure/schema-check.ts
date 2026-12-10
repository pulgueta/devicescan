import type { Page } from "@/library/domain/page";
import {
  sqliteDocumentEventLog,
  sqliteDocumentRepository,
} from "@/library/infrastructure/sqlite-library";
import type { SqlDatabase } from "@/shared/application/sql-database";
import { MIGRATIONS, migrate } from "@/shared/infrastructure/migrations";
import { inQueue, inTransaction } from "@/shared/infrastructure/sql-transaction";

import type { StorageCheckItem } from "../application/storage-check";

const DOCUMENT_ID = "check-document";
const ROUTE_ID = "check-route";
const PAGE_IDS = ["check-page-2", "check-page-1"];

function page(id: string): Page {
  return {
    id,
    imageFile: `${id}.page`,
    originalFile: `${id}.original`,
    filter: "auto",
    filterIntensity: 1,
    removeShadows: true,
    cropQuad: {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 4031, y: 0 },
      bottomRight: { x: 4031, y: 3023 },
      bottomLeft: { x: 0, y: 3023 },
    },
    rotation: 0,
    width: 2480,
    height: 3508,
  };
}

type ConnectionState = {
  user_version: number;
  foreign_keys: number;
  recursive_triggers: number;
};

/**
 * Runs the real migrations and the real library adapters on a database. The storage check uses
 * it on the encrypted check database of the device.
 */
export async function checkSchema(db: SqlDatabase): Promise<Omit<StorageCheckItem, "label">> {
  await migrate(db);
  const documents = sqliteDocumentRepository(db);
  const log = sqliteDocumentEventLog(db);
  const start = Date.now();

  await inTransaction(db, async (tx) => {
    await tx.runAsync(
      "INSERT INTO routes (id, kind, short_name, full_name, host) VALUES (?, ?, ?, ?, ?)",
      [ROUTE_ID, "folder", "Check", "Check folder", "this phone"],
    );
  });
  await documents.create(
    { id: DOCUMENT_ID, title: "Check", docType: "other", createdAt: new Date(start) },
    PAGE_IDS.map(page),
    [
      {
        kind: "captured",
        documentId: DOCUMENT_ID,
        occurredAt: new Date(start),
        pageCount: PAGE_IDS.length,
        source: "camera",
      },
      {
        kind: "processed",
        documentId: DOCUMENT_ID,
        occurredAt: new Date(start + 1),
        shadowsRemoved: true,
        wordsFound: 0,
      },
    ],
  );
  // This event and the route of the document change in one transaction.
  await log.append({
    kind: "exported",
    documentId: DOCUMENT_ID,
    occurredAt: new Date(start + 2),
    routeId: ROUTE_ID,
    routeName: "Check folder",
    host: "this phone",
  });
  const updateRefused = await inTransaction(db, async (tx) => {
    await tx.runAsync("UPDATE document_events SET occurred_at = 0 WHERE document_id = ?", [
      DOCUMENT_ID,
    ]);
  }).then(
    () => false,
    (error: unknown) => String(error).includes("The event log is append-only."),
  );

  const [state, document, pages, events] = await Promise.all([
    inQueue(db, (connection) =>
      connection.getFirstAsync<ConnectionState>(
        `SELECT user_version, foreign_keys, recursive_triggers
        FROM pragma_user_version, pragma_foreign_keys, pragma_recursive_triggers`,
        [],
      ),
    ),
    documents.findById(DOCUMENT_ID),
    documents.pagesOf(DOCUMENT_ID),
    log.eventsFor(DOCUMENT_ID),
  ]);
  const version = state?.user_version ?? 0;
  const pagesInOrder = pages.map((item) => item.id).join() === PAGE_IDS.join();
  const eventsInOrder =
    events.map((event) => event.kind).join() === ["captured", "processed", "exported"].join();
  const routeId = document?.routeId ?? "none";
  // The value names a problem only when it is present.
  const problems = [
    state?.foreign_keys === 1 ? null : "foreign keys off",
    state?.recursive_triggers === 1 ? null : "recursive triggers off",
    updateRefused ? null : "update not refused",
  ].filter((problem) => problem !== null);

  return {
    pass:
      version === MIGRATIONS.length &&
      problems.length === 0 &&
      document?.pageCount === PAGE_IDS.length &&
      pagesInOrder &&
      eventsInOrder &&
      routeId === ROUTE_ID,
    value: [
      `Version ${version}, ${pages.length} pages${pagesInOrder ? " in order" : ""}, ${events.length} events${eventsInOrder ? " in order" : ""}, route ${routeId}`,
      ...problems,
    ].join(", "),
  };
}
