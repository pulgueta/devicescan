import type { Document } from "../domain/document";
import type { DocumentEvent } from "../domain/document-event";
import type { Page } from "../domain/page";

export type DocumentRepository = {
  list(): Promise<Document[]>;
  findById(id: string): Promise<Document | null>;
};

/** A new document. The page count comes from its pages. Only an export sets the route. */
export type NewDocument = Omit<Document, "pageCount" | "routeId">;

/** The writes and the page reads that the save use case needs. */
export type DocumentStore = {
  /**
   * Saves a new document, its pages and its first events in one transaction, so that no document
   * is without an event. The order of `pages` and of `events` is kept. Use
   * `EventRecorder.append()` for the events after this.
   */
  create(
    document: NewDocument,
    pages: readonly Page[],
    events: readonly [DocumentEvent, ...DocumentEvent[]],
  ): Promise<void>;
  /** Gives the pages of a document in their order. */
  pagesOf(documentId: string): Promise<Page[]>;
};

export type DocumentEventLog = {
  eventsFor(documentId: string): Promise<DocumentEvent[]>;
};

/** Appends to the event log. No code changes or deletes an event. */
export type EventRecorder = {
  /**
   * Appends an event after its step is complete. An `exported` event also sets the route of the
   * document, in the same transaction: the two change together or not at all.
   */
  append(event: DocumentEvent): Promise<void>;
};
