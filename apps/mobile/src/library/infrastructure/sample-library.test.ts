import { describe, expect, test } from "bun:test";

import { sampleDocumentEventLog, sampleDocumentRepository } from "./sample-library";

describe("sample library", () => {
  test("has the six sample documents", async () => {
    const documents = await sampleDocumentRepository.list();

    expect(
      documents.map((document) => [document.title, document.pageCount, document.routeId]),
    ).toEqual([
      ["Electricity bill", 2, "paperless"],
      ["Rent contract 2026", 6, null],
      ["Pharmacy receipt", 1, "paperless"],
      ["Passport", 2, null],
      ["Bank letter", 1, "nas"],
      ["Car insurance", 3, null],
    ]);
  });

  test("finds a document by its id and gives nothing for an unknown id", async () => {
    const [first] = await sampleDocumentRepository.list();

    expect(await sampleDocumentRepository.findById(first?.id ?? "")).toEqual(first ?? null);
    expect(await sampleDocumentRepository.findById("unknown")).toBeNull();
  });

  test("starts each log with the capture of the document", async () => {
    const documents = await sampleDocumentRepository.list();
    const logs = await Promise.all(
      documents.map((document) => sampleDocumentEventLog.eventsFor(document.id)),
    );

    expect(logs.map((events) => events[0])).toMatchObject(
      documents.map((document) => ({
        kind: "captured",
        documentId: document.id,
        pageCount: document.pageCount,
        occurredAt: document.createdAt,
      })),
    );
  });

  test("has an export in the log only for a document with a route, and to that route", async () => {
    const documents = await sampleDocumentRepository.list();
    const logs = await Promise.all(
      documents.map((document) => sampleDocumentEventLog.eventsFor(document.id)),
    );
    const exportedTo = logs.map((events) =>
      events.flatMap((event) => (event.kind === "exported" ? [event.routeId] : [])),
    );

    expect(exportedTo).toEqual(
      documents.map((document) => (document.routeId === null ? [] : [document.routeId])),
    );
  });

  test("has no events for an unknown document", async () => {
    expect(await sampleDocumentEventLog.eventsFor("unknown")).toEqual([]);
  });
});
