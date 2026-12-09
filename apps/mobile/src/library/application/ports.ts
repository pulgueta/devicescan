import type { Document } from "../domain/document";
import type { DocumentEvent } from "../domain/document-event";

export type DocumentRepository = {
  list(): Promise<Document[]>;
  findById(id: string): Promise<Document | null>;
};

export type DocumentEventLog = {
  eventsFor(documentId: string): Promise<DocumentEvent[]>;
};
