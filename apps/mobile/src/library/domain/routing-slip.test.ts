import { describe, expect, test } from "bun:test";

import type { DocumentEvent } from "./document-event";
import { buildRoutingSlip } from "./routing-slip";

const documentId = "bill";

const captured: DocumentEvent = {
  kind: "captured",
  documentId,
  occurredAt: new Date("2026-12-01T13:02:00Z"),
  pageCount: 2,
  source: "camera",
};
const processed: DocumentEvent = {
  kind: "processed",
  documentId,
  occurredAt: new Date("2026-12-01T13:02:10Z"),
  shadowsRemoved: true,
  wordsFound: 412,
};
const encrypted: DocumentEvent = {
  kind: "encrypted",
  documentId,
  occurredAt: new Date("2026-12-01T13:02:20Z"),
};
const exported: DocumentEvent = {
  kind: "exported",
  documentId,
  occurredAt: new Date("2026-12-01T13:03:00Z"),
  routeId: "paperless",
  routeName: "Paperless-ngx",
  host: "paperless.home",
};

describe("buildRoutingSlip", () => {
  test("has no steps when the log is empty", () => {
    expect(buildRoutingSlip([])).toEqual([]);
  });

  test("keeps the data of each event in its step", () => {
    const slip = buildRoutingSlip([captured, processed, encrypted, exported]);

    expect(slip).toEqual([
      { event: captured, leavesPhone: false },
      { event: processed, leavesPhone: false },
      { event: encrypted, leavesPhone: false },
      { event: exported, leavesPhone: true },
    ]);
  });

  test("puts events that are out of order into time order", () => {
    const slip = buildRoutingSlip([exported, encrypted, captured, processed]);

    expect(slip.map((step) => step.event.kind)).toEqual([
      "captured",
      "processed",
      "encrypted",
      "exported",
    ]);
  });

  test("keeps the log order for events at the same time", () => {
    const sameTime = { ...encrypted, occurredAt: processed.occurredAt };
    const slip = buildRoutingSlip([captured, processed, sameTime]);

    expect(slip.map((step) => step.event.kind)).toEqual(["captured", "processed", "encrypted"]);
  });

  test("marks each export when the document has more than one", () => {
    const second: DocumentEvent = {
      ...exported,
      occurredAt: new Date("2026-12-02T08:00:00Z"),
      routeId: "nas",
      routeName: "NAS",
      host: "nas.home",
    };
    const slip = buildRoutingSlip([captured, exported, second]);

    expect(slip.map((step) => step.leavesPhone)).toEqual([false, true, true]);
  });

  test("keeps all steps on the phone when the document has no export", () => {
    const slip = buildRoutingSlip([captured, processed, encrypted]);

    expect(slip.map((step) => step.leavesPhone)).toEqual([false, false, false]);
  });

  test("does not change the log", () => {
    const log = [exported, captured];
    buildRoutingSlip(log);
    expect(log).toEqual([exported, captured]);
  });
});
