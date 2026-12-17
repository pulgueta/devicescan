import type { SqlDatabase, SqlStatements } from "@/shared/application/sql-database";
import { inQueue, inTransaction } from "@/shared/infrastructure/sql-transaction";

import type {
  DocumentEventLog,
  DocumentRepository,
  DocumentStore,
  Draft,
  DraftPage,
  DraftPageData,
  DraftPageFiles,
  DraftStore,
  EventRecorder,
  PageQuality,
} from "../application/ports";
import type { DocType, Document } from "../domain/document";
import type { CaptureSource, DocumentEvent } from "../domain/document-event";
import type { CropQuad, Page, PageFilter, PagePoint } from "../domain/page";

// The SQLite adapters of the library ports. The schema is in shared/infrastructure/migrations.ts.
// Each public method uses `inTransaction()` or `inQueue()` once. The write functions below take
// the handle of the transaction, so that no public method runs in another one.

type DocumentRow = {
  id: string;
  title: string;
  doc_type: string;
  created_at: number;
  route_id: string | null;
  page_count: number;
  first_page_file: string | null;
};

type PageRow = {
  source: string | null;
  id: string;
  image_file: string;
  original_file: string | null;
  filter: string;
  filter_intensity: number;
  remove_shadows: number;
  crop_quad: string;
  rotation: number;
  width: number;
  height: number;
};

type DraftPageRow = PageRow & { quality: string | null };

type EventRow = {
  document_id: string;
  kind: string;
  occurred_at: number;
  payload_json: string;
};

// A draft (the open batch) is not in the Library list, the search or the document screen.
const SELECT_DOCUMENTS = `
  SELECT id, title, doc_type, created_at, route_id,
    (SELECT count(*) FROM pages WHERE pages.document_id = documents.id) AS page_count,
    (SELECT image_file FROM pages WHERE pages.document_id = documents.id
      ORDER BY position LIMIT 1) AS first_page_file
  FROM documents WHERE is_draft = 0`;

const SAVED_ORIGINALS = `original_file IS NOT NULL
  AND document_id IN (SELECT id FROM documents WHERE is_draft = 0)`;

const PAGE_COLUMNS = `id, image_file, original_file, filter, filter_intensity, remove_shadows,
  crop_quad, rotation, width, height, source`;

// The tables have no CHECK constraint for these names. Thus the read checks each value.
const DOC_TYPES: Record<DocType, true> = { receipt: true, letter: true, id: true, other: true };
const FILTERS: Record<PageFilter, true> = {
  auto: true,
  colour: true,
  greyscale: true,
  "black-and-white": true,
  original: true,
  whiteboard: true,
  "faded-text": true,
};
const QUALITIES: Record<PageQuality, true> = { blur: true, glare: true, both: true, kept: true };
const ROTATIONS: readonly Page["rotation"][] = [0, 90, 180, 270];

function isNameIn<T extends string>(names: Record<T, true>, value: string): value is T {
  return Object.keys(names).includes(value);
}

function invalid(column: string, value: unknown): Error {
  return new Error(`The column ${column} has a value that the app does not know: ${String(value)}`);
}

/** The fields of a JSON object, or no fields for other JSON. */
function fieldsOf(json: string): Map<string, unknown> {
  const value: unknown = JSON.parse(json);
  return new Map<string, unknown>(
    typeof value === "object" && value !== null ? Object.entries(value) : [],
  );
}

function toDocument(row: DocumentRow): Document {
  if (!isNameIn(DOC_TYPES, row.doc_type)) throw invalid("documents.doc_type", row.doc_type);
  return {
    id: row.id,
    title: row.title,
    docType: row.doc_type,
    pageCount: row.page_count,
    createdAt: new Date(row.created_at),
    routeId: row.route_id,
    firstPageFile: row.first_page_file,
  };
}

function toCropQuad(json: string): CropQuad {
  const fields = fieldsOf(json);
  const corner = (name: keyof CropQuad): PagePoint => {
    const point = fields.get(name);
    if (
      typeof point === "object" &&
      point !== null &&
      "x" in point &&
      "y" in point &&
      typeof point.x === "number" &&
      typeof point.y === "number"
    ) {
      return { x: point.x, y: point.y };
    }
    throw invalid("pages.crop_quad", json);
  };
  return {
    topLeft: corner("topLeft"),
    topRight: corner("topRight"),
    bottomRight: corner("bottomRight"),
    bottomLeft: corner("bottomLeft"),
  };
}

/**
 * Reads the record that the detector found no outline. It is a key in the crop quadrilateral JSON,
 * because it tells where the crop comes from. Thus it needs no new column.
 */
function isNoOutlineFound(json: string): boolean {
  const value = fieldsOf(json).get("noOutlineFound");
  if (value === undefined) return false;
  if (value === true) return true;
  throw invalid("pages.crop_quad", json);
}

/** The JSON of the crop quadrilateral, with the record that the detector found no outline. */
function cropQuadJson(page: Page): string {
  return JSON.stringify(
    page.noOutlineFound === true ? { ...page.cropQuad, noOutlineFound: true } : page.cropQuad,
  );
}

function toPage(row: PageRow): Page {
  const rotation = ROTATIONS.find((value) => value === row.rotation);
  if (rotation === undefined) throw invalid("pages.rotation", row.rotation);
  if (!isNameIn(FILTERS, row.filter)) throw invalid("pages.filter", row.filter);
  return {
    id: row.id,
    ...(row.source === "pdf" ? { isPdf: true } : {}),
    imageFile: row.image_file,
    originalFile: row.original_file,
    filter: row.filter,
    filterIntensity: row.filter_intensity,
    removeShadows: row.remove_shadows === 1,
    cropQuad: toCropQuad(row.crop_quad),
    ...(isNoOutlineFound(row.crop_quad) ? { noOutlineFound: true } : {}),
    rotation,
    width: row.width,
    height: row.height,
  };
}

/** The values of the columns of a page after `id`, `document_id` and `position`. */
function pageValues(page: Page) {
  return [
    page.imageFile,
    page.originalFile,
    page.filter,
    page.filterIntensity,
    page.removeShadows ? 1 : 0,
    cropQuadJson(page),
    page.rotation,
    page.width,
    page.height,
  ];
}

function draftPageValues(page: DraftPageData, source: CaptureSource) {
  return [...pageValues(page), page.isPdf ? "pdf" : source, page.quality ?? null];
}

/** The data of an event without the fields that have their own column. */
function payloadJson(event: DocumentEvent): string {
  const { kind: _kind, documentId: _documentId, occurredAt: _occurredAt, ...payload } = event;
  return JSON.stringify(payload);
}

const isNumber = (value: unknown) => typeof value === "number";
const isText = (value: unknown) => typeof value === "string";
const isFlag = (value: unknown) => typeof value === "boolean";
const isCaptureSource = (value: unknown): value is CaptureSource =>
  value === "camera" || value === "import";

function toEvent(row: EventRow): DocumentEvent {
  const fields = fieldsOf(row.payload_json);
  const field = <T>(name: string, isType: (value: unknown) => value is T): T => {
    const value = fields.get(name);
    if (!isType(value)) throw invalid("document_events.payload_json", row.payload_json);
    return value;
  };
  const base = { documentId: row.document_id, occurredAt: new Date(row.occurred_at) };

  switch (row.kind) {
    case "captured":
      return {
        ...base,
        kind: "captured",
        pageCount: field("pageCount", isNumber),
        // An event with no source is from the camera.
        source: fields.has("source") ? field("source", isCaptureSource) : "camera",
      };
    case "processed":
      return {
        ...base,
        kind: "processed",
        shadowsRemoved: field("shadowsRemoved", isFlag),
        // No word count when no text recognition ran.
        ...(fields.has("wordsFound") && { wordsFound: field("wordsFound", isNumber) }),
      };
    case "encrypted":
      return { ...base, kind: "encrypted" };
    case "exported":
      return {
        ...base,
        kind: "exported",
        routeId: field("routeId", isText),
        routeName: field("routeName", isText),
        host: field("host", isText),
      };
    default:
      throw invalid("document_events.kind", row.kind);
  }
}

/** Fails when an event is not for the document. */
function checkEventsAreFor(documentId: string, events: readonly DocumentEvent[]) {
  const other = events.find((event) => event.documentId !== documentId);
  if (other !== undefined) {
    throw new Error(
      `The event is for the document ${other.documentId}, not for the document ${documentId}.`,
    );
  }
}

/** Fails when the document is not the draft. */
async function checkIsDraft(tx: SqlStatements, documentId: string) {
  const row = await tx.getFirstAsync("SELECT 1 FROM documents WHERE id = ? AND is_draft = 1", [
    documentId,
  ]);
  if (row === null) throw new Error(`The document ${documentId} is not the open batch.`);
}

/**
 * Reads the draft with its pages in their order, or `null` when no draft exists. With
 * `documentId`, gives `null` also when that document is not the draft.
 */
async function readDraft(tx: SqlStatements, documentId?: string): Promise<Draft | null> {
  const draft = await tx.getFirstAsync<{ id: string; created_at: number }>(
    "SELECT id, created_at FROM documents WHERE is_draft = 1",
    [],
  );
  if (draft === null || (documentId !== undefined && draft.id !== documentId)) return null;
  const pages = await tx.getAllAsync<DraftPageRow>(
    `SELECT ${PAGE_COLUMNS}, quality FROM pages WHERE document_id = ? ORDER BY position`,
    [draft.id],
  );
  return {
    id: draft.id,
    createdAt: new Date(draft.created_at),
    pages: pages.map((row) => {
      // A page with no source is from the camera, as an event with no source.
      // A PDF is an import on the routing slip.
      const source = row.source === "pdf" ? "import" : (row.source ?? "camera");
      if (!isCaptureSource(source)) {
        throw invalid("pages.source", row.source);
      }
      if (row.quality !== null && !isNameIn(QUALITIES, row.quality)) {
        throw invalid("pages.quality", row.quality);
      }
      const page: DraftPage = Object.assign(toPage(row), { source });
      if (row.quality !== null) page.quality = row.quality;
      return page;
    }),
  };
}

/**
 * Gives the page numbers 0 to N - 1 to the pages of the document in the order of `pageIds`. The
 * pair of the document and the position is unique, and SQLite checks it after each row. Thus the
 * first pass makes each position negative and the second pass writes the final positions (the T1
 * rule for a reorder).
 */
async function writePositions(tx: SqlStatements, documentId: string, pageIds: readonly string[]) {
  await tx.runAsync("UPDATE pages SET position = -1 - position WHERE document_id = ?", [
    documentId,
  ]);
  // Each update must wait for the update before it: the transaction runs one statement at a time.
  await pageIds.reduce(async (previous, pageId, position) => {
    await previous;
    await tx.runAsync("UPDATE pages SET position = ? WHERE id = ? AND document_id = ?", [
      position,
      pageId,
      documentId,
    ]);
  }, Promise.resolve());
}

/** The ids of the pages of the document in their order. */
async function pageIdsOf(tx: SqlStatements, documentId: string) {
  const rows = await tx.getAllAsync<{ id: string }>(
    "SELECT id FROM pages WHERE document_id = ? ORDER BY position",
    [documentId],
  );
  return rows.map((row) => row.id);
}

const UPDATE_PAGE = `UPDATE pages SET image_file = ?, original_file = ?, filter = ?, filter_intensity = ?,
  remove_shadows = ?, crop_quad = ?, rotation = ?, width = ?, height = ?`;

function pageFilesForChange(
  tx: SqlStatements,
  documentId: string,
  pageId: string,
  kind: "draft" | "saved",
) {
  return tx.getFirstAsync<DraftPageFiles>(
    `SELECT image_file AS imageFile, original_file AS originalFile FROM pages
    WHERE id = ? AND document_id = (SELECT id FROM documents WHERE id = ? AND is_draft = ?)`,
    [pageId, documentId, kind === "draft" ? 1 : 0],
  );
}

/** Appends the events in their order. */
async function insertEvents(tx: SqlStatements, events: readonly DocumentEvent[]) {
  // Each event must wait for the event before it, so that the order of append is kept.
  await events.reduce(async (previous, event) => {
    await previous;
    await insertEvent(tx, event);
  }, Promise.resolve());
}

/** Appends an event. An `exported` event also sets the route of its document. */
async function insertEvent(tx: SqlStatements, event: DocumentEvent): Promise<void> {
  await tx.runAsync(
    "INSERT INTO document_events (document_id, kind, occurred_at, payload_json) VALUES (?, ?, ?, ?)",
    [event.documentId, event.kind, event.occurredAt.getTime(), payloadJson(event)],
  );
  if (event.kind === "exported") {
    await tx.runAsync("UPDATE documents SET route_id = ? WHERE id = ?", [
      event.routeId,
      event.documentId,
    ]);
  }
}

export function sqliteDocumentRepository(
  db: SqlDatabase,
): DocumentRepository & DocumentStore & DraftStore {
  return {
    list: async () =>
      (
        await inQueue(db, (connection) =>
          connection.getAllAsync<DocumentRow>(`${SELECT_DOCUMENTS} ORDER BY created_at DESC`, []),
        )
      ).map(toDocument),

    findById: async (id) => {
      const row = await inQueue(db, (connection) =>
        connection.getFirstAsync<DocumentRow>(`${SELECT_DOCUMENTS} AND id = ?`, [id]),
      );
      return row === null ? null : toDocument(row);
    },

    create: (document, pages, events) =>
      inTransaction(db, async (tx) => {
        checkEventsAreFor(document.id, events);
        await tx.runAsync(
          "INSERT INTO documents (id, title, doc_type, created_at) VALUES (?, ?, ?, ?)",
          [document.id, document.title, document.docType, document.createdAt.getTime()],
        );
        // One statement for all pages. The position of a page is its index in `pages`.
        if (pages.length > 0) {
          await tx.runAsync(
            `INSERT INTO pages (id, document_id, position, image_file, original_file, filter,
              filter_intensity, remove_shadows, crop_quad, rotation, width, height, source)
            VALUES ${pages.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`,
            pages.flatMap((page, position) => [
              page.id,
              document.id,
              position,
              ...pageValues(page),
              page.isPdf ? "pdf" : null,
            ]),
          );
        }
        await insertEvents(tx, events);
      }),

    pagesOf: async (documentId) =>
      (
        await inQueue(db, (connection) =>
          connection.getAllAsync<PageRow>(
            `SELECT ${PAGE_COLUMNS} FROM pages
            WHERE document_id = (SELECT id FROM documents WHERE id = ? AND is_draft = 0)
            ORDER BY position`,
            [documentId],
          ),
        )
      ).map(toPage),

    savedOriginals: async () => {
      const rows = await inQueue(db, (connection) =>
        connection.getAllAsync<{ original_file: string }>(
          `SELECT DISTINCT original_file FROM pages WHERE ${SAVED_ORIGINALS}`,
          [],
        ),
      );
      return rows.map((row) => row.original_file);
    },

    clearSavedOriginals: () =>
      inTransaction(db, async (tx) => {
        await tx.runAsync(`UPDATE pages SET original_file = NULL WHERE ${SAVED_ORIGINALS}`, []);
      }),

    deleteDocument: async (documentId) => {
      let files: DraftPageFiles[] = [];
      await inTransaction(db, async (tx) => {
        const saved = await tx.getFirstAsync(
          "SELECT 1 FROM documents WHERE id = ? AND is_draft = 0",
          [documentId],
        );
        if (saved === null) throw new Error(`${documentId} is not a saved document.`);
        files = await tx.getAllAsync<DraftPageFiles>(
          `SELECT image_file AS imageFile, original_file AS originalFile FROM pages
          WHERE document_id = ? ORDER BY position`,
          [documentId],
        );
        await tx.runAsync("DELETE FROM documents WHERE id = ? AND is_draft = 0", [documentId]);
      });
      return files;
    },

    replaceDocumentPage: async (documentId, page) => {
      const replaced: DraftPageFiles[] = [];
      await inTransaction(db, async (tx) => {
        const files = await pageFilesForChange(tx, documentId, page.id, "saved");
        if (files === null) return;
        replaced.push(files);
        await tx.runAsync(`${UPDATE_PAGE} WHERE id = ? AND document_id = ?`, [
          ...pageValues(page),
          page.id,
          documentId,
        ]);
      });
      const [old] = replaced;
      if (old === undefined) {
        throw new Error(`The page ${page.id} is not in the document ${documentId}.`);
      }
      return old;
    },

    findDraft: () => inQueue(db, (connection) => readDraft(connection)),

    createDraft: (document, page, source) =>
      inTransaction(db, async (tx) => {
        // The unique index refuses a second draft.
        await tx.runAsync(
          "INSERT INTO documents (id, title, doc_type, created_at, is_draft) VALUES (?, ?, ?, ?, 1)",
          [document.id, document.title, document.docType, document.createdAt.getTime()],
        );
        await tx.runAsync(
          `INSERT INTO pages (id, document_id, position, image_file, original_file, filter,
            filter_intensity, remove_shadows, crop_quad, rotation, width, height, source, quality)
          VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [page.id, document.id, ...draftPageValues(page, source)],
        );
      }),

    addDraftPage: (documentId, page, source) =>
      inTransaction(db, async (tx) => {
        await checkIsDraft(tx, documentId);
        await tx.runAsync(
          `INSERT INTO pages (id, document_id, position, image_file, original_file, filter,
            filter_intensity, remove_shadows, crop_quad, rotation, width, height, source, quality)
          VALUES (?, ?, (SELECT coalesce(max(position), -1) + 1 FROM pages WHERE document_id = ?),
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [page.id, documentId, documentId, ...draftPageValues(page, source)],
        );
      }),

    // The events come from the draft that this transaction reads, not from a read before it.
    saveDraft: (documentId, eventsFor) =>
      inTransaction(db, async (tx) => {
        const draft = await readDraft(tx, documentId);
        if (draft === null) throw new Error(`The document ${documentId} is not the open batch.`);
        const events = eventsFor(draft);
        checkEventsAreFor(documentId, events);
        await tx.runAsync(
          "UPDATE pages SET quality = NULL WHERE document_id = ? AND quality IS NOT NULL",
          [documentId],
        );
        await tx.runAsync("UPDATE documents SET is_draft = 0 WHERE id = ?", [documentId]);
        await insertEvents(tx, events);
      }),

    // The read and the delete are in one transaction: the names are those of the removed rows. The
    // cascade removes the pages. A draft has no events.
    discardDraft: async (documentId) => {
      let files: DraftPageFiles[] = [];
      await inTransaction(db, async (tx) => {
        files = await tx.getAllAsync<{ imageFile: string; originalFile: string | null }>(
          `SELECT image_file AS imageFile, original_file AS originalFile FROM pages
          WHERE document_id = (SELECT id FROM documents WHERE id = ? AND is_draft = 1)
          ORDER BY position`,
          [documentId],
        );
        await tx.runAsync("DELETE FROM documents WHERE id = ? AND is_draft = 1", [documentId]);
      });
      return files;
    },

    // A change of a page in a draft writes no event (owner decision 4 of the storage proposal).
    replaceDraftPage: async (documentId, page, source) => {
      const replaced: DraftPageFiles[] = [];
      await inTransaction(db, async (tx) => {
        const files = await pageFilesForChange(tx, documentId, page.id, "draft");
        if (files === null) throw new Error(`The page ${page.id} is not in the open batch.`);
        replaced.push(files);
        await tx.runAsync(
          `${UPDATE_PAGE}, source = ?, quality = ? WHERE id = ? AND document_id = ?`,
          [...draftPageValues(page, source), page.id, documentId],
        );
      });
      const [files] = replaced;
      // The transaction gives the names or fails.
      if (files === undefined) throw new Error(`The page ${page.id} is not in the open batch.`);
      return files;
    },

    // The read, the delete and the new numbers are in one transaction: the names are those of the
    // deleted row, and the positions never have a gap.
    deleteDraftPage: async (documentId, pageId) => {
      const deleted: DraftPageFiles[] = [];
      await inTransaction(db, async (tx) => {
        const files = await pageFilesForChange(tx, documentId, pageId, "draft");
        if (files === null) return;
        deleted.push(files);
        await tx.runAsync("DELETE FROM pages WHERE id = ? AND document_id = ?", [
          pageId,
          documentId,
        ]);
        const rest = await pageIdsOf(tx, documentId);
        if (rest.length === 0) {
          // A draft with no page is not an open batch.
          await tx.runAsync("DELETE FROM documents WHERE id = ? AND is_draft = 1", [documentId]);
        } else {
          await writePositions(tx, documentId, rest);
        }
      });
      return deleted[0] ?? null;
    },

    reorderDraftPages: (documentId, pageIds) =>
      inTransaction(db, async (tx) => {
        await checkIsDraft(tx, documentId);
        const current = await pageIdsOf(tx, documentId);
        const given = new Set(pageIds);
        if (
          given.size !== pageIds.length ||
          given.size !== current.length ||
          current.some((id) => !given.has(id))
        ) {
          throw new Error("The new order must have each page of the open batch one time.");
        }
        await writePositions(tx, documentId, pageIds);
      }),
  };
}

export function sqliteDocumentEventLog(db: SqlDatabase): DocumentEventLog & EventRecorder {
  return {
    eventsFor: async (documentId) =>
      (
        await inQueue(db, (connection) =>
          connection.getAllAsync<EventRow>(
            // rowid keeps the order of append for events at the same time.
            `SELECT document_id, kind, occurred_at, payload_json FROM document_events
            WHERE document_id = ? ORDER BY occurred_at, rowid`,
            [documentId],
          ),
        )
      ).map(toEvent),

    append: (event) => inTransaction(db, (tx) => insertEvent(tx, event)),
  };
}
