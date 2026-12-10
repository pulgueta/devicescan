import type { Document } from "../domain/document";
import type { DocumentEvent } from "../domain/document-event";
import type { Page } from "../domain/page";

export type DocumentRepository = {
  list(): Promise<Document[]>;
  findById(id: string): Promise<Document | null>;
};

/**
 * A new document. The page count and the first page come from its pages. Only an export sets the
 * route.
 */
export type NewDocument = Omit<Document, "pageCount" | "routeId" | "firstPageFile">;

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

/**
 * Encrypted files of page images. A name comes from the app, for example a page id, and has 1 to
 * 200 letters, digits, ".", "_" and "-". A name is used one time: a new version of a page gets a
 * new name, the database keeps that name, and the caller removes the old file after the commit.
 */
export type PageFiles = {
  /**
   * Encrypts the bytes and writes them to a new file with the name. Fails when a file with the name
   * exists, and does not change that file. Of two writes of one name, one fails.
   *
   * After an app crash, the name has the complete file or no file, and a temporary file can stay
   * (see `removeTemporaryFiles`). A power loss is not covered: the file system adapter cannot
   * flush a file to the disk (no fsync). A damaged file fails on read, because of the GCM tag. A
   * read never gives wrong bytes.
   */
  write(name: string, bytes: Uint8Array): Promise<void>;
  /** Reads and decrypts a file. Fails when the file does not exist or does not decrypt. */
  read(name: string): Promise<Uint8Array>;
  /** Removes a file. Does nothing when the file does not exist. */
  remove(name: string): Promise<void>;
  /**
   * Removes the temporary files that writes left after a crash, and gives their count. Call it at
   * the app start, before a write starts: a write that is in progress then fails.
   */
  removeTemporaryFiles(): Promise<number>;
};
