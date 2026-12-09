import type { Route } from "@/export/domain/route";
import { nas, paperless } from "@/export/infrastructure/sample-routes";

import type { DocumentEventLog, DocumentRepository } from "../application/ports";
import type { DocType, Document } from "../domain/document";
import type { DocumentEvent } from "../domain/document-event";

type Sample = {
  id: string;
  title: string;
  docType: DocType;
  pageCount: number;
  /** A local time of this phone, thus the sample shows the same clock time in each zone. */
  capturedAt: Date;
  wordsFound: number;
  route: Route | null;
};

const samples: Sample[] = [
  {
    id: "electricity-bill",
    title: "Electricity bill",
    docType: "receipt",
    pageCount: 2,
    capturedAt: new Date(2026, 11, 1, 14, 2),
    wordsFound: 412,
    route: paperless,
  },
  {
    id: "rent-contract-2026",
    title: "Rent contract 2026",
    docType: "other",
    pageCount: 6,
    capturedAt: new Date(2026, 10, 28, 18, 40),
    wordsFound: 2954,
    route: null,
  },
  {
    id: "pharmacy-receipt",
    title: "Pharmacy receipt",
    docType: "receipt",
    pageCount: 1,
    capturedAt: new Date(2026, 10, 27, 12, 15),
    wordsFound: 86,
    route: paperless,
  },
  {
    id: "passport",
    title: "Passport",
    docType: "id",
    pageCount: 2,
    capturedAt: new Date(2026, 10, 20, 9, 30),
    wordsFound: 64,
    route: null,
  },
  {
    id: "bank-letter",
    title: "Bank letter",
    docType: "letter",
    pageCount: 1,
    capturedAt: new Date(2026, 10, 14, 16, 5),
    wordsFound: 238,
    route: nas,
  },
  {
    id: "car-insurance",
    title: "Car insurance",
    docType: "letter",
    pageCount: 3,
    capturedAt: new Date(2026, 10, 9, 11, 20),
    wordsFound: 1120,
    route: null,
  },
];

function toDocument({ id, title, docType, pageCount, capturedAt, route }: Sample): Document {
  return { id, title, docType, pageCount, createdAt: capturedAt, routeId: route?.id ?? null };
}

function toEvents({ id, pageCount, capturedAt, wordsFound, route }: Sample): DocumentEvent[] {
  const after = (seconds: number) => new Date(capturedAt.getTime() + seconds * 1000);
  const events: DocumentEvent[] = [
    { kind: "captured", documentId: id, occurredAt: capturedAt, pageCount },
    {
      kind: "processed",
      documentId: id,
      occurredAt: after(20),
      shadowsRemoved: true,
      wordsFound,
    },
    { kind: "encrypted", documentId: id, occurredAt: after(40) },
  ];

  if (route !== null) {
    events.push({
      kind: "exported",
      documentId: id,
      occurredAt: after(60),
      routeId: route.id,
      routeName: route.fullName,
      host: route.host,
    });
  }

  return events;
}

const documents = samples.map(toDocument);
const events = samples.flatMap(toEvents);

export const sampleDocumentRepository: DocumentRepository = {
  list: () => Promise.resolve(documents),
  findById: (id) => Promise.resolve(documents.find((document) => document.id === id) ?? null),
};

export const sampleDocumentEventLog: DocumentEventLog = {
  eventsFor: (documentId) =>
    Promise.resolve(events.filter((event) => event.documentId === documentId)),
};
