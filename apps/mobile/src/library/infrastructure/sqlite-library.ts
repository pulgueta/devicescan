import type { SqlDatabase, SqlStatements } from "@/shared/application/sql-database";
import { inQueue, inTransaction } from "@/shared/infrastructure/sql-transaction";

import type {
  DocumentEventLog,
  DocumentRepository,
  DocumentStore,
  EventRecorder,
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

type EventRow = {
  document_id: string;
  kind: string;
  occurred_at: number;
  payload_json: string;
};

const SELECT_DOCUMENTS = `
  SELECT id, title, doc_type, created_at, route_id,
    (SELECT count(*) FROM pages WHERE pages.document_id = documents.id) AS page_count,
    (SELECT image_file FROM pages WHERE pages.document_id = documents.id
      ORDER BY position LIMIT 1) AS first_page_file
  FROM documents`;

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

export function sqliteDocumentRepository(db: SqlDatabase): DocumentRepository & DocumentStore {
  return {
    list: async () =>
      (
        await inQueue(db, (connection) =>
          connection.getAllAsync<DocumentRow>(`${SELECT_DOCUMENTS} ORDER BY created_at DESC`, []),
        )
      ).map(toDocument),

    findById: async (id) => {
      const row = await inQueue(db, (connection) =>
        connection.getFirstAsync<DocumentRow>(`${SELECT_DOCUMENTS} WHERE id = ?`, [id]),
      );
      return row === null ? null : toDocument(row);
    },

    create: (document, pages, events) =>
      inTransaction(db, async (tx) => {
        const other = events.find((event) => event.documentId !== document.id);
        if (other !== undefined) {
          throw new Error(
            `The event is for the document ${other.documentId}, not for the document ${document.id}.`,
          );
        }
        await tx.runAsync(
          "INSERT INTO documents (id, title, doc_type, created_at) VALUES (?, ?, ?, ?)",
          [document.id, document.title, document.docType, document.createdAt.getTime()],
        );
        // One statement for all pages. The position of a page is its index in `pages`.
        if (pages.length > 0) {
          await tx.runAsync(
            `INSERT INTO pages (id, document_id, position, image_file, original_file, filter,
              filter_intensity, remove_shadows, crop_quad, rotation, width, height)
            VALUES ${pages.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`,
            pages.flatMap((page, position) => [
              page.id,
              document.id,
              position,
              page.imageFile,
              page.originalFile,
              page.filter,
              page.filterIntensity,
              page.removeShadows ? 1 : 0,
              cropQuadJson(page),
              page.rotation,
              page.width,
              page.height,
            ]),
          );
        }
        // Each event must wait for the event before it, so that the order of append is kept.
        await events.reduce(async (previous, event) => {
          await previous;
          await insertEvent(tx, event);
        }, Promise.resolve());
      }),

    pagesOf: async (documentId) =>
      (
        await inQueue(db, (connection) =>
          connection.getAllAsync<PageRow>(
            `SELECT id, image_file, original_file, filter, filter_intensity, remove_shadows,
              crop_quad, rotation, width, height
            FROM pages WHERE document_id = ? ORDER BY position`,
            [documentId],
          ),
        )
      ).map(toPage),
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
