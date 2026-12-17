import { beforeEach, describe, expect, test } from "bun:test";

import { MIGRATIONS, migrate } from "@/shared/infrastructure/migrations";
import { inTransaction } from "@/shared/infrastructure/sql-transaction";
import { bunSqlDatabase } from "@/shared/test-support/bun-sql-database";

import type { Draft, NewDocument } from "../application/ports";
import type { DocumentEvent } from "../domain/document-event";
import type { Page } from "../domain/page";
import { sqliteDocumentEventLog, sqliteDocumentRepository } from "./sqlite-library";

const bill: NewDocument = {
  id: "bill",
  title: "Electricity bill",
  docType: "receipt",
  createdAt: new Date("2026-12-01T13:02:00Z"),
};

const letter: NewDocument = {
  id: "letter",
  title: "Bank letter",
  docType: "letter",
  createdAt: new Date("2026-11-14T15:05:00Z"),
};

function page(id: string, overrides: Partial<Page> = {}): Page {
  return {
    id,
    imageFile: `${id}.page`,
    originalFile: `${id}.original`,
    filter: "auto",
    filterIntensity: 1,
    removeShadows: true,
    cropQuad: {
      topLeft: { x: 10, y: 20 },
      topRight: { x: 3990, y: 15 },
      bottomRight: { x: 4000, y: 3000 },
      bottomLeft: { x: 5, y: 2990 },
    },
    rotation: 0,
    width: 2480,
    height: 3508,
    ...overrides,
  };
}

const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 13, minute));

/** The first event of a new document. */
function captured(documentId: string, pageCount: number, minute = 0): DocumentEvent {
  return { kind: "captured", documentId, occurredAt: at(minute), pageCount, source: "camera" };
}

function exported(documentId: string, routeId: string, minute: number): DocumentEvent {
  return {
    kind: "exported",
    documentId,
    occurredAt: at(minute),
    routeId,
    routeName: routeId === "nas" ? "Home NAS" : "Paperless-ngx",
    host: `${routeId}.home`,
  };
}

let db: ReturnType<typeof bunSqlDatabase>;
let documents: ReturnType<typeof sqliteDocumentRepository>;
let log: ReturnType<typeof sqliteDocumentEventLog>;

beforeEach(async () => {
  db = bunSqlDatabase();
  await migrate(db);
  await db.execAsync(`
    INSERT INTO routes (id, kind, short_name, full_name, host) VALUES
      ('paperless', 'paperless', 'Paperless', 'Paperless-ngx', 'paperless.home'),
      ('nas', 'smb', 'NAS', 'Home NAS', 'nas.home');
  `);
  documents = sqliteDocumentRepository(db);
  log = sqliteDocumentEventLog(db);
});

const failure = (promise: Promise<unknown>) => promise.then(() => null).catch(String);

describe("SQLite document repository", () => {
  test("keeps a version 1 page without a PDF mark and stores the mark on a new page", async () => {
    const old = bunSqlDatabase();
    await migrate(old, MIGRATIONS.slice(0, 1));
    await old.execAsync("INSERT INTO documents VALUES ('old', 'Scan', 'other', 0, NULL)");
    await old.runAsync(
      "INSERT INTO pages VALUES ('p1', 'old', 0, 'image', 'photo', 'auto', 1, 0, ?, 0, 100, 100)",
      [JSON.stringify(page("p1").cropQuad)],
    );
    await migrate(old);
    const store = sqliteDocumentRepository(old);
    const legacy = await store.pagesOf("old");
    expect(legacy.map((item) => [item.id, item.isPdf])).toEqual([["p1", undefined]]);
    const pdf = page("pdf", { isPdf: true, filter: "original", removeShadows: false });
    await store.create(bill, [pdf], [captured("bill", 1)]);
    expect(await store.pagesOf("bill")).toEqual([pdf]);
  });

  test("saves a document with its pages and reads them in order", async () => {
    const pages = [
      page("p2", { originalFile: null, filter: "whiteboard", filterIntensity: 0.4 }),
      page("p1", { removeShadows: false, rotation: 270 }),
    ];

    await documents.create(bill, pages, [captured("bill", 2)]);

    expect(await documents.findById("bill")).toEqual({
      ...bill,
      pageCount: 2,
      routeId: null,
      firstPageFile: "p2.page",
    });
    expect(await documents.pagesOf("bill")).toEqual(pages);
  });

  test("writes the first events with the document, in their order", async () => {
    const processed: DocumentEvent = {
      kind: "processed",
      documentId: "bill",
      occurredAt: at(0),
      shadowsRemoved: false,
      wordsFound: 0,
    };
    const encrypted: DocumentEvent = { kind: "encrypted", documentId: "bill", occurredAt: at(0) };

    await documents.create(bill, [page("b1")], [captured("bill", 1), processed, encrypted]);

    expect(await log.eventsFor("bill")).toEqual([captured("bill", 1), processed, encrypted]);
  });

  test("saves nothing when a first event fails", async () => {
    const error = await failure(
      documents.create(bill, [page("b1")], [captured("bill", 1), exported("bill", "unknown", 1)]),
    );

    expect(error).toContain("FOREIGN KEY");
    expect(await documents.findById("bill")).toBeNull();
    expect(await documents.pagesOf("bill")).toEqual([]);
    expect(await log.eventsFor("bill")).toEqual([]);
  });

  test("refuses a first event of another document", async () => {
    await documents.create(letter, [page("l1")], [captured("letter", 1)]);

    const error = await failure(documents.create(bill, [page("b1")], [captured("letter", 1)]));

    expect(error).toContain("The event is for the document letter, not for the document bill.");
    expect(await documents.findById("bill")).toBeNull();
    expect(await log.eventsFor("letter")).toEqual([captured("letter", 1)]);
  });

  test("lists the documents with the newest first", async () => {
    await documents.create(letter, [page("l1")], [captured("letter", 1)]);
    await documents.create(bill, [page("b1"), page("b2")], [captured("bill", 2)]);

    expect(await documents.list()).toEqual([
      { ...bill, pageCount: 2, routeId: null, firstPageFile: "b1.page" },
      { ...letter, pageCount: 1, routeId: null, firstPageFile: "l1.page" },
    ]);
  });

  test("gives no first page file for a document with no page", async () => {
    await documents.create(bill, [], [captured("bill", 0)]);

    expect(await documents.findById("bill")).toMatchObject({ pageCount: 0, firstPageFile: null });
  });

  test("gives nothing for an unknown document", async () => {
    expect(await documents.findById("unknown")).toBeNull();
    expect(await documents.pagesOf("unknown")).toEqual([]);
  });

  test("does not list a document of an open transaction that then fails", async () => {
    const inserted = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const failed = inTransaction(db, async (tx) => {
      await tx.runAsync(
        "INSERT INTO documents (id, title, doc_type, created_at) VALUES (?, ?, ?, ?)",
        ["draft", "Draft", "other", 0],
      );
      inserted.resolve();
      await gate.promise;
      throw new Error("The save failed.");
    });
    // The list starts while the transaction is open and has a document that is not committed.
    await inserted.promise;
    const listed = documents.list();

    gate.resolve();

    expect(await failure(failed)).toContain("The save failed.");
    expect(await listed).toEqual([]);
  });

  test("refuses to read a value that the app does not know", async () => {
    await documents.create(bill, [page("b1")], [captured("bill", 1)]);
    await db.execAsync("UPDATE pages SET filter = 'sepia'");

    expect(await failure(documents.pagesOf("bill"))).toContain(
      "The column pages.filter has a value that the app does not know: sepia",
    );
  });

  test("saves nothing when one page fails", async () => {
    await documents.create(letter, [page("p1")], [captured("letter", 1)]);

    // The page id "p1" is already in use. Thus the second page fails.
    const error = await failure(
      documents.create(bill, [page("p0"), page("p1")], [captured("bill", 2)]),
    );

    expect(error).toContain("UNIQUE");
    expect(await documents.findById("bill")).toBeNull();
    expect(await documents.pagesOf("letter")).toEqual([page("p1")]);
  });

  test("keeps the record that the detector found no outline in the crop quadrilateral", async () => {
    const pages = [page("p1", { noOutlineFound: true }), page("p2")];

    await documents.create(bill, pages, [captured("bill", 2)]);

    expect(await documents.pagesOf("bill")).toEqual(pages);
    const rows = await db.getAllAsync<{ crop_quad: string }>(
      "SELECT crop_quad FROM pages ORDER BY position",
      [],
    );
    expect(rows.map((row) => JSON.parse(row.crop_quad))).toEqual([
      { ...page("p1").cropQuad, noOutlineFound: true },
      page("p2").cropQuad,
    ]);
  });

  test("refuses a record of no outline that is not true", async () => {
    await documents.create(bill, [page("b1")], [captured("bill", 1)]);
    await db.execAsync("UPDATE pages SET crop_quad = json_set(crop_quad, '$.noOutlineFound', 0)");

    expect(await failure(documents.pagesOf("bill"))).toContain(
      "The column pages.crop_quad has a value that the app does not know",
    );
  });

  test("refuses a crop quadrilateral that is not JSON", async () => {
    await documents.create(bill, [page("b1")], [captured("bill", 1)]);

    expect(await failure(db.execAsync("UPDATE pages SET crop_quad = '{\"topLeft\":'"))).toContain(
      "CHECK constraint failed",
    );
  });
});

describe("SQLite event log", () => {
  beforeEach(async () => {
    await documents.create(bill, [page("b1"), page("b2")], [captured("bill", 2, 2)]);
    await documents.create(letter, [page("l1")], [captured("letter", 1, 1)]);
  });

  test("gives the events of one document in the order of their time", async () => {
    const encrypted: DocumentEvent = { kind: "encrypted", documentId: "bill", occurredAt: at(4) };
    const otherDocument: DocumentEvent = {
      kind: "encrypted",
      documentId: "letter",
      occurredAt: at(1),
    };
    const processed: DocumentEvent = {
      kind: "processed",
      documentId: "bill",
      occurredAt: at(3),
      shadowsRemoved: true,
      wordsFound: 412,
    };
    // The appends run at the same time. Each one waits for the transaction before it.
    await Promise.all([encrypted, otherDocument, processed].map((event) => log.append(event)));

    expect(await log.eventsFor("bill")).toEqual([captured("bill", 2, 2), processed, encrypted]);
    expect(await log.eventsFor("unknown")).toEqual([]);
  });

  test("keeps the order of append for events at the same time", async () => {
    await log.append({ kind: "encrypted", documentId: "bill", occurredAt: at(5) });
    await log.append(exported("bill", "nas", 5));

    expect((await log.eventsFor("bill")).map((event) => event.kind)).toEqual([
      "captured",
      "encrypted",
      "exported",
    ]);
  });

  test("refuses a change or a deletion of an event", async () => {
    expect(await failure(db.execAsync("UPDATE document_events SET kind = 'encrypted'"))).toContain(
      "The event log is append-only.",
    );
    expect(await failure(db.execAsync("DELETE FROM document_events"))).toContain(
      "The event log is append-only.",
    );
    expect(await log.eventsFor("bill")).toEqual([captured("bill", 2, 2)]);
  });

  test("refuses an INSERT OR REPLACE with the id of an event", async () => {
    const row = await db.getFirstAsync<{ id: string }>(
      "SELECT id FROM document_events WHERE document_id = ?",
      ["bill"],
    );

    const error = await failure(
      db.runAsync(
        `INSERT OR REPLACE INTO document_events (id, document_id, kind, occurred_at, payload_json)
        VALUES (?, 'bill', 'captured', 99, '{"pageCount":42}')`,
        [row?.id ?? ""],
      ),
    );

    expect(error).toContain("The event log is append-only.");
    expect(await log.eventsFor("bill")).toEqual([captured("bill", 2, 2)]);
  });

  test("refuses a payload that is not JSON", async () => {
    const error = await failure(
      db.runAsync(
        "INSERT INTO document_events (document_id, kind, occurred_at, payload_json) VALUES (?, ?, ?, ?)",
        ["bill", "encrypted", 5, "{damaged"],
      ),
    );

    expect(error).toContain("CHECK constraint failed");
    expect(await log.eventsFor("bill")).toEqual([captured("bill", 2, 2)]);
  });

  test("reads a capture with no source as a capture with the camera", async () => {
    await db.runAsync(
      "INSERT INTO document_events (document_id, kind, occurred_at, payload_json) VALUES (?, ?, ?, ?)",
      ["letter", "captured", at(7).getTime(), '{"pageCount":1}'],
    );

    expect((await log.eventsFor("letter")).at(-1)).toEqual(captured("letter", 1, 7));
  });

  test("keeps an import and a processed event with no word count", async () => {
    const imported: DocumentEvent = {
      kind: "captured",
      documentId: "bill",
      occurredAt: at(6),
      pageCount: 2,
      source: "import",
    };
    const cleaned: DocumentEvent = {
      kind: "processed",
      documentId: "bill",
      occurredAt: at(7),
      shadowsRemoved: false,
    };
    await log.append(imported);
    await log.append(cleaned);

    expect(await log.eventsFor("bill")).toEqual([captured("bill", 2, 2), imported, cleaned]);
    const payloads = await db.getAllAsync<{ payload_json: string }>(
      "SELECT payload_json FROM document_events WHERE document_id = ? ORDER BY occurred_at",
      ["bill"],
    );
    expect(payloads.at(-1)?.payload_json).toBe('{"shadowsRemoved":false}');
  });

  test("refuses a word count or a source of the wrong type", async () => {
    await db.runAsync(
      "INSERT INTO document_events (document_id, kind, occurred_at, payload_json) VALUES (?, ?, ?, ?)",
      ["letter", "processed", at(8).getTime(), '{"shadowsRemoved":false,"wordsFound":"many"}'],
    );
    await db.runAsync(
      "INSERT INTO document_events (document_id, kind, occurred_at, payload_json) VALUES (?, ?, ?, ?)",
      ["bill", "captured", at(8).getTime(), '{"pageCount":1,"source":"fax"}'],
    );

    expect(await failure(log.eventsFor("letter"))).toContain("document_events.payload_json");
    expect(await failure(log.eventsFor("bill"))).toContain("document_events.payload_json");
  });

  test("sets the route of the document with each export, and keeps each send", async () => {
    await log.append(exported("bill", "paperless", 10));
    await log.append(exported("bill", "nas", 11));
    await log.append(exported("bill", "nas", 12));

    expect((await documents.findById("bill"))?.routeId).toBe("nas");
    expect((await documents.findById("letter"))?.routeId).toBeNull();
    expect(await log.eventsFor("bill")).toEqual([
      captured("bill", 2, 2),
      exported("bill", "paperless", 10),
      exported("bill", "nas", 11),
      exported("bill", "nas", 12),
    ]);
  });

  test("writes neither the export event nor the route when the export cannot be saved", async () => {
    await log.append(exported("bill", "paperless", 10));

    const error = await failure(log.append(exported("bill", "unknown-route", 11)));

    expect(error).toContain("FOREIGN KEY");
    expect((await documents.findById("bill"))?.routeId).toBe("paperless");
    expect(await log.eventsFor("bill")).toEqual([
      captured("bill", 2, 2),
      exported("bill", "paperless", 10),
    ]);
  });

  test("refuses an event for an unknown document", async () => {
    const error = await failure(
      log.append({ kind: "encrypted", documentId: "unknown", occurredAt: at(1) }),
    );

    expect(error).toContain("FOREIGN KEY");
  });
});

describe("foreign key rules", () => {
  test("deletes the pages and the events of a deleted document, and nothing else", async () => {
    await documents.create(bill, [page("b1"), page("b2")], [captured("bill", 2)]);
    await documents.create(letter, [page("l1")], [captured("letter", 1)]);
    await log.append(exported("bill", "paperless", 10));

    await db.runAsync("DELETE FROM documents WHERE id = ?", ["bill"]);

    expect(await documents.pagesOf("bill")).toEqual([]);
    expect(await log.eventsFor("bill")).toEqual([]);
    expect(await documents.pagesOf("letter")).toEqual([page("l1")]);
    expect(await log.eventsFor("letter")).toEqual([captured("letter", 1)]);
    expect(await db.getAllAsync("SELECT id FROM routes ORDER BY id", [])).toEqual([
      { id: "folder" },
      { id: "nas" },
      { id: "paperless" },
      { id: "share-sheet" },
    ]);
  });

  test("refuses to delete a route that a document holds", async () => {
    await documents.create(bill, [page("b1")], [captured("bill", 1)]);
    await log.append(exported("bill", "paperless", 10));

    const error = await failure(db.runAsync("DELETE FROM routes WHERE id = ?", ["paperless"]));

    expect(error).toContain("FOREIGN KEY");
    expect((await documents.findById("bill"))?.routeId).toBe("paperless");
  });
});

/** The position and the source of each page of a document, in their order. */
const positions = (documentId: string) =>
  db.getAllAsync<{ id: string; position: number; source: string | null }>(
    "SELECT id, position, source FROM pages WHERE document_id = ? ORDER BY position",
    [documentId],
  );

describe("SQLite draft store", () => {
  const scan: NewDocument = {
    id: "draft",
    title: "Scan 1 Dec 2026, 14:02",
    docType: "other",
    createdAt: at(2),
  };

  /** The three events of a save, as the batch use case makes them. */
  const saveEvents = (
    documentId: string,
    pageCount: number,
  ): [DocumentEvent, ...DocumentEvent[]] => [
    { kind: "captured", documentId, occurredAt: at(2), pageCount, source: "import" },
    { kind: "processed", documentId, occurredAt: at(9), shadowsRemoved: false },
    { kind: "encrypted", documentId, occurredAt: at(9) },
  ];

  test("gives no draft when no batch is open", async () => {
    expect(await documents.findDraft()).toBeNull();
  });

  test("makes the draft with its first page and no event, and the list, the search and the document screen do not show it", async () => {
    await documents.create(bill, [page("b1")], [captured("bill", 1)]);

    await documents.createDraft(scan, page("d1"), "camera");

    expect(await documents.findDraft()).toEqual({
      id: "draft",
      createdAt: at(2),
      pages: [{ ...page("d1"), source: "camera" }],
    });
    expect(await log.eventsFor("draft")).toEqual([]);
    expect((await documents.list()).map((document) => document.id)).toEqual(["bill"]);
    expect(await documents.findById("draft")).toBeNull();
  });

  test("keeps PDF pages separate from photos after a draft edit and Save", async () => {
    const pdf = page("pdf", { isPdf: true, filter: "original", removeShadows: false });
    const next = { ...pdf, id: "next" };
    await documents.createDraft(scan, pdf, "import");
    await documents.addDraftPage("draft", page("photo"), "import");
    await documents.addDraftPage("draft", page("camera"), "camera");
    await documents.addDraftPage("draft", next, "import");
    const store = sqliteDocumentRepository(db);
    expect((await store.findDraft())?.pages).toEqual([
      { ...pdf, source: "import" },
      { ...page("photo"), source: "import" },
      { ...page("camera"), source: "camera" },
      { ...next, source: "import" },
    ]);
    const turned = { ...pdf, rotation: 90 } as const;
    await store.replaceDraftPage("draft", turned, "import");
    await store.saveDraft("draft", () => saveEvents("draft", 4));
    expect(await store.pagesOf("draft")).toEqual([turned, page("photo"), page("camera"), next]);
  });

  test("keeps the quality of each draft page outside the crop until Save", async () => {
    await documents.createDraft(scan, { ...page("d1"), quality: "both" }, "camera");
    await documents.addDraftPage("draft", { ...page("d2"), quality: "glare" }, "import");

    const reopened = sqliteDocumentRepository(db);
    expect((await reopened.findDraft())?.pages.map((p) => p.quality)).toEqual(["both", "glare"]);
    await reopened.replaceDraftPage("draft", { ...page("d1"), quality: "kept" }, "camera");
    expect((await documents.findDraft())?.pages.map((p) => p.quality)).toEqual(["kept", "glare"]);
    expect(await db.getFirstAsync("SELECT crop_quad FROM pages WHERE id = 'd1'", [])).toEqual({
      crop_quad: JSON.stringify(page("d1").cropQuad),
    });

    await documents.saveDraft("draft", () => saveEvents("draft", 2));
    expect(await documents.pagesOf("draft")).toEqual([page("d1"), page("d2")]);
    expect(await db.getAllAsync("SELECT id FROM pages WHERE quality IS NOT NULL", [])).toEqual([]);
  });

  test("refuses a quality value that the app does not know", async () => {
    await documents.createDraft(scan, page("d1"), "camera");
    await db.execAsync("UPDATE pages SET quality = 'other'");
    expect(await failure(documents.findDraft())).toContain("pages.quality");
  });

  test("refuses a second draft and keeps the first", async () => {
    await documents.createDraft(scan, page("d1"), "camera");

    const error = await failure(
      documents.createDraft({ ...scan, id: "second" }, page("s1"), "camera"),
    );

    expect(error).toContain("UNIQUE");
    expect((await documents.findDraft())?.id).toBe("draft");
    expect(await positions("second")).toEqual([]);
  });

  test("adds each next page at the next position, with its source", async () => {
    await documents.createDraft(scan, page("d1"), "camera");

    await documents.addDraftPage("draft", page("d2"), "import");
    await documents.addDraftPage("draft", page("d3"), "camera");

    expect(await positions("draft")).toEqual([
      { id: "d1", position: 0, source: "camera" },
      { id: "d2", position: 1, source: "import" },
      { id: "d3", position: 2, source: "camera" },
    ]);
    expect((await documents.findDraft())?.pages.map((draftPage) => draftPage.source)).toEqual([
      "camera",
      "import",
      "camera",
    ]);
  });

  test("refuses a page for a document that is not the draft", async () => {
    await documents.create(bill, [page("b1")], [captured("bill", 1)]);

    const error = await failure(documents.addDraftPage("bill", page("b2"), "camera"));

    expect(error).toContain("The document bill is not the open batch.");
    expect(await documents.pagesOf("bill")).toEqual([page("b1")]);
  });

  test("saves the draft in one transaction: it clears the draft flag and appends the three events", async () => {
    await documents.createDraft(scan, page("d1"), "import");
    await documents.addDraftPage("draft", page("d2"), "import");

    await documents.saveDraft("draft", () => saveEvents("draft", 2));

    expect(await documents.findDraft()).toBeNull();
    expect(await documents.findById("draft")).toEqual({
      ...scan,
      pageCount: 2,
      routeId: null,
      firstPageFile: "d1.page",
    });
    expect(await log.eventsFor("draft")).toEqual([...saveEvents("draft", 2)]);
  });

  test("saves nothing when an event fails", async () => {
    await documents.createDraft(scan, page("d1"), "camera");

    const error = await failure(
      documents.saveDraft("draft", () => [captured("draft", 1), exported("draft", "unknown", 3)]),
    );

    expect(error).toContain("FOREIGN KEY");
    expect((await documents.findDraft())?.id).toBe("draft");
    expect(await documents.findById("draft")).toBeNull();
    expect(await log.eventsFor("draft")).toEqual([]);
  });

  test("refuses to save a document that is not the draft, or an event of another document", async () => {
    await documents.create(bill, [page("b1")], [captured("bill", 1)]);
    await documents.createDraft(scan, page("d1"), "camera");

    expect(await failure(documents.saveDraft("bill", () => saveEvents("bill", 1)))).toContain(
      "The document bill is not the open batch.",
    );
    expect(await failure(documents.saveDraft("draft", () => saveEvents("bill", 1)))).toContain(
      "The event is for the document bill, not for the document draft.",
    );
    expect(await log.eventsFor("bill")).toEqual([captured("bill", 1)]);
    expect((await documents.findDraft())?.id).toBe("draft");
  });

  test("makes the events from the pages that the save transaction reads, also from a page that the caller did not read", async () => {
    await documents.createDraft(scan, page("d1"), "import");
    const read = await documents.findDraft();
    await documents.addDraftPage("draft", page("d2"), "camera");
    const given: Draft[] = [];

    await documents.saveDraft("draft", (draft) => {
      given.push(draft);
      return [
        {
          kind: "captured",
          documentId: "draft",
          occurredAt: draft.createdAt,
          pageCount: draft.pages.length,
          source: draft.pages.at(-1)?.source ?? "import",
        },
      ];
    });

    expect(read?.pages).toHaveLength(1);
    expect(given.map((draft) => draft.pages.map((draftPage) => draftPage.id))).toEqual([
      ["d1", "d2"],
    ]);
    expect(await log.eventsFor("draft")).toEqual([
      { kind: "captured", documentId: "draft", occurredAt: at(2), pageCount: 2, source: "camera" },
    ]);
  });

  test("gives back the files of the pages that the discard removed, and nothing for a document that is not the draft", async () => {
    await documents.create(bill, [page("b1")], [captured("bill", 1)]);
    await documents.createDraft(scan, page("d1"), "camera");
    await documents.addDraftPage("draft", page("d2", { originalFile: null }), "camera");

    expect(await documents.discardDraft("bill")).toEqual([]);
    expect(await documents.pagesOf("bill")).toEqual([page("b1")]);
    expect(await documents.discardDraft("draft")).toEqual([
      { imageFile: "d1.page", originalFile: "d1.original" },
      { imageFile: "d2.page", originalFile: null },
    ]);
    expect(await documents.discardDraft("draft")).toEqual([]);
  });

  test("discards the draft and its pages, and nothing else", async () => {
    await documents.create(bill, [page("b1")], [captured("bill", 1)]);
    await documents.createDraft(scan, page("d1"), "camera");
    await documents.addDraftPage("draft", page("d2"), "camera");

    await documents.discardDraft("draft");
    // A saved document is never discarded.
    await documents.discardDraft("bill");

    expect(await documents.findDraft()).toBeNull();
    expect(await positions("draft")).toEqual([]);
    expect(await documents.pagesOf("bill")).toEqual([page("b1")]);
    expect(await log.eventsFor("bill")).toEqual([captured("bill", 1)]);
    // The next batch can start.
    await documents.createDraft({ ...scan, id: "next" }, page("n1"), "camera");
    expect((await documents.findDraft())?.id).toBe("next");
  });
});

/** The count of all events, to show that a change wrote no event. */
const eventCount = async () =>
  (await db.getFirstAsync<{ count: number }>("SELECT count(*) AS count FROM document_events", []))
    ?.count;

describe("SQLite store: changes of a page", () => {
  const scan: NewDocument = {
    id: "draft",
    title: "Scan 1 Dec 2026, 14:02",
    docType: "other",
    createdAt: at(2),
  };

  /** A draft with the pages d1, d2 and d3, and a saved document "bill" with the page b1. */
  async function draftOfThree() {
    await documents.create(bill, [page("b1")], [captured("bill", 1)]);
    await documents.createDraft(scan, page("d1"), "camera");
    await documents.addDraftPage("draft", page("d2"), "import");
    await documents.addDraftPage("draft", page("d3"), "camera");
  }

  describe("replaceDocumentPage", () => {
    test("gives the old names and keeps the source, position, other pages and events", async () => {
      await draftOfThree();
      await documents.saveDraft("draft", () => [captured("draft", 3)]);
      const changed = page("d2", {
        imageFile: "new.page",
        originalFile: "new.original",
        rotation: 90,
        filter: "colour",
        filterIntensity: 0.4,
        removeShadows: false,
        noOutlineFound: true,
        width: 800,
        height: 600,
      });
      expect(await documents.replaceDocumentPage("draft", changed)).toEqual({
        imageFile: "d2.page",
        originalFile: "d2.original",
      });
      expect(await documents.pagesOf("draft")).toEqual([page("d1"), changed, page("d3")]);
      expect(
        await db.getFirstAsync("SELECT source, position FROM pages WHERE id = ?", ["d2"]),
      ).toEqual({ source: "import", position: 1 });
      expect(await log.eventsFor("draft")).toEqual([captured("draft", 3)]);
      expect(await eventCount()).toBe(2);
    });

    test("does not show or change a page of the open batch", async () => {
      await draftOfThree();
      expect(await documents.pagesOf("draft")).toEqual([]);
      expect(
        await failure(documents.replaceDocumentPage("draft", page("d1", { rotation: 90 }))),
      ).toContain("The page d1 is not in the document draft.");
      expect((await documents.findDraft())?.pages[0]?.rotation).toBe(0);
    });

    test("refuses a page of another saved document", async () => {
      await draftOfThree();
      await documents.saveDraft("draft", () => [captured("draft", 3)]);
      expect(
        await failure(documents.replaceDocumentPage("draft", page("b1", { rotation: 90 }))),
      ).toContain("The page b1 is not in the document draft.");
      expect(await documents.pagesOf("bill")).toEqual([page("b1")]);
    });
  });

  describe("replaceDraftPage", () => {
    test("changes the row of the page in its place, and gives the file names that it had", async () => {
      await draftOfThree();
      const events = await eventCount();
      const retaken = page("d2", {
        imageFile: "d2-new.page",
        originalFile: "d2-new.original",
        cropQuad: {
          topLeft: { x: 1, y: 2 },
          topRight: { x: 30, y: 3 },
          bottomRight: { x: 31, y: 40 },
          bottomLeft: { x: 2, y: 41 },
        },
        noOutlineFound: true,
        width: 1000,
        height: 1400,
      });

      expect(await documents.replaceDraftPage("draft", retaken, "camera")).toEqual({
        imageFile: "d2.page",
        originalFile: "d2.original",
      });
      expect((await documents.findDraft())?.pages).toEqual([
        { ...page("d1"), source: "camera" },
        { ...retaken, source: "camera" },
        { ...page("d3"), source: "camera" },
      ]);
      expect(await eventCount()).toBe(events);
    });

    test("keeps the rotation that the page gets", async () => {
      await draftOfThree();

      await documents.replaceDraftPage(
        "draft",
        page("d1", { imageFile: "d1-turned.page", rotation: 90, width: 3508, height: 2480 }),
        "camera",
      );

      expect((await documents.findDraft())?.pages[0]).toMatchObject({
        imageFile: "d1-turned.page",
        originalFile: "d1.original",
        rotation: 90,
        width: 3508,
        height: 2480,
      });
    });

    test("refuses a page of a saved document or a page that is not in the draft, and changes nothing", async () => {
      await draftOfThree();

      expect(
        await failure(documents.replaceDraftPage("bill", page("b1", { rotation: 90 }), "camera")),
      ).toContain("The page b1 is not in the open batch.");
      expect(
        await failure(documents.replaceDraftPage("draft", page("b1", { rotation: 90 }), "camera")),
      ).toContain("The page b1 is not in the open batch.");
      expect(await documents.pagesOf("bill")).toEqual([page("b1")]);
      expect((await documents.findDraft())?.pages.map((item) => item.rotation)).toEqual([0, 0, 0]);
    });
  });

  describe("deleteDraftPage", () => {
    test("deletes the row, numbers the other pages again with no gap, and gives the file names", async () => {
      await draftOfThree();
      const events = await eventCount();

      expect(await documents.deleteDraftPage("draft", "d1")).toEqual({
        imageFile: "d1.page",
        originalFile: "d1.original",
      });
      expect(await positions("draft")).toEqual([
        { id: "d2", position: 0, source: "import" },
        { id: "d3", position: 1, source: "camera" },
      ]);
      expect(await eventCount()).toBe(events);
    });

    test("deletes a page in the middle and the last page", async () => {
      await draftOfThree();

      await documents.deleteDraftPage("draft", "d2");
      expect((await positions("draft")).map((row) => [row.id, row.position])).toEqual([
        ["d1", 0],
        ["d3", 1],
      ]);
      await documents.deleteDraftPage("draft", "d3");
      expect((await positions("draft")).map((row) => [row.id, row.position])).toEqual([["d1", 0]]);
      // The next page goes after the last page.
      await documents.addDraftPage("draft", page("d4"), "camera");
      expect((await positions("draft")).map((row) => [row.id, row.position])).toEqual([
        ["d1", 0],
        ["d4", 1],
      ]);
    });

    test("discards the draft with its last page, and the next batch can start", async () => {
      await draftOfThree();
      await documents.deleteDraftPage("draft", "d1");
      await documents.deleteDraftPage("draft", "d2");

      expect(await documents.deleteDraftPage("draft", "d3")).toEqual({
        imageFile: "d3.page",
        originalFile: "d3.original",
      });
      expect(await documents.findDraft()).toBeNull();
      expect(await db.getFirstAsync("SELECT id FROM documents WHERE id = 'draft'", [])).toBeNull();
      await documents.createDraft({ ...scan, id: "next" }, page("n1"), "camera");
      expect((await documents.findDraft())?.id).toBe("next");
    });

    test("deletes nothing, and gives nothing, for a page of a saved document or an unknown page", async () => {
      await draftOfThree();

      expect(await documents.deleteDraftPage("bill", "b1")).toBeNull();
      expect(await documents.deleteDraftPage("draft", "b1")).toBeNull();
      expect(await documents.deleteDraftPage("draft", "unknown")).toBeNull();
      expect(await documents.pagesOf("bill")).toEqual([page("b1")]);
      expect(await log.eventsFor("bill")).toEqual([captured("bill", 1)]);
      expect((await positions("draft")).map((row) => row.id)).toEqual(["d1", "d2", "d3"]);
    });
  });

  describe("reorderDraftPages", () => {
    test("writes the new order in one transaction: the first, a middle and the last page move", async () => {
      await draftOfThree();
      const events = await eventCount();

      await documents.reorderDraftPages("draft", ["d2", "d1", "d3"]);
      expect((await positions("draft")).map((row) => [row.id, row.position])).toEqual([
        ["d2", 0],
        ["d1", 1],
        ["d3", 2],
      ]);
      await documents.reorderDraftPages("draft", ["d2", "d3", "d1"]);
      expect((await positions("draft")).map((row) => row.id)).toEqual(["d2", "d3", "d1"]);
      await documents.reorderDraftPages("draft", ["d1", "d2", "d3"]);
      expect((await positions("draft")).map((row) => [row.id, row.position])).toEqual([
        ["d1", 0],
        ["d2", 1],
        ["d3", 2],
      ]);
      // The source of each page moves with it.
      expect((await documents.findDraft())?.pages.map((item) => item.source)).toEqual([
        "camera",
        "import",
        "camera",
      ]);
      expect(await eventCount()).toBe(events);
    });

    test("refuses an order that does not have each page of the draft one time, and changes nothing", async () => {
      await draftOfThree();

      for (const order of [
        ["d2", "d1"],
        ["d1", "d2", "d3", "b1"],
        ["d1", "d1", "d2"],
        // Each page is in it, but one page two times.
        ["d1", "d2", "d2", "d3"],
        [],
      ]) {
        // oxlint-disable-next-line no-await-in-loop -- One refusal at a time.
        expect(await failure(documents.reorderDraftPages("draft", order))).toContain(
          "The new order must have each page of the open batch one time.",
        );
      }
      expect((await positions("draft")).map((row) => row.id)).toEqual(["d1", "d2", "d3"]);
    });

    test("refuses a saved document", async () => {
      await draftOfThree();

      expect(await failure(documents.reorderDraftPages("bill", ["b1"]))).toContain(
        "The document bill is not the open batch.",
      );
      expect(await documents.pagesOf("bill")).toEqual([page("b1")]);
    });
  });
});

test("Only saved pages give original file names. Clear only their original file column.", async () => {
  const photo = page("one", { rotation: 90, filterIntensity: 0.4 });
  const pdf = page("two", { isPdf: true, filter: "original", removeShadows: false });
  const old = page("old", { originalFile: null });
  await documents.create(bill, [photo, old], [captured("bill", 2)]);
  await documents.create(letter, [pdf], [captured("letter", 1)]);
  await documents.createDraft({ ...letter, id: "draft" }, page("three"), "camera");
  const draft = await documents.findDraft();

  expect((await documents.savedOriginals()).sort()).toEqual(["one.original", "two.original"]);
  await documents.clearSavedOriginals();

  expect(await documents.savedOriginals()).toEqual([]);
  expect(await documents.pagesOf("bill")).toEqual([{ ...photo, originalFile: null }, old]);
  expect(await documents.pagesOf("letter")).toEqual([{ ...pdf, originalFile: null }]);
  expect(await documents.findDraft()).toEqual(draft);
  expect(await log.eventsFor("bill")).toEqual([captured("bill", 2)]);
});

test("Delete a saved document with its pages and events and give its file names in order.", async () => {
  await documents.create(
    bill,
    [page("b"), page("a", { originalFile: null })],
    [captured("bill", 2), exported("bill", "nas", 1)],
  );
  await documents.create(letter, [page("other")], [captured("letter", 1)]);

  expect(await documents.deleteDocument("bill")).toEqual([
    { imageFile: "b.page", originalFile: "b.original" },
    { imageFile: "a.page", originalFile: null },
  ]);

  expect(await documents.findById("bill")).toBeNull();
  expect(await db.getAllAsync("SELECT id FROM pages WHERE document_id = ?", ["bill"])).toEqual([]);
  expect(await log.eventsFor("bill")).toEqual([]);
  expect(await documents.pagesOf("letter")).toEqual([page("other")]);
  expect(await log.eventsFor("letter")).toEqual([captured("letter", 1)]);
});

test("Refuse a delete for the open batch or an unknown document.", async () => {
  await documents.createDraft(bill, page("one"), "camera");
  const draft = await documents.findDraft();
  expect(await failure(documents.deleteDocument("bill"))).toContain("not a saved document");
  expect(await failure(documents.deleteDocument("unknown"))).toContain("not a saved document");
  expect(await documents.findDraft()).toEqual(draft);
});
