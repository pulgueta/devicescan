import type { Document } from "../domain/document";
import type { CaptureSource, DocumentEvent } from "../domain/document-event";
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

/** Writes and page reads for saved documents. */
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
  /** Gives the pages in order. A draft or an unknown document gives an empty list. */
  pagesOf(documentId: string): Promise<Page[]>;
  /** Gives the original file names of saved pages only. */
  savedOriginals(): Promise<string[]>;
  /** Clears the original file names of saved pages in one transaction. */
  clearSavedOriginals(): Promise<void>;
  /** Deletes a saved document and gives its page file names. Refuses a draft or an unknown id. */
  deleteDocument(documentId: string): Promise<DraftPageFiles[]>;
  /**
   * Changes one page of a saved document in one transaction. Keeps the source and position,
   * writes no event and gives the old file names after the commit. Fails for a draft or a
   * page that is not in the document.
   */
  replaceDocumentPage(documentId: string, page: Page): Promise<DraftPageFiles>;
};

/** A warning for a photo, or the decision to keep that photo (Q31). */
export type PageQuality = "blur" | "glare" | "both" | "kept";

/** Only a draft page can have a quality warning. No value means no warning. */
export type DraftPageData = Page & { quality?: PageQuality };

/** A page of the open batch, and where it came from. */
export type DraftPage = DraftPageData & { source: CaptureSource };

/**
 * The open batch of the scan screen: a draft document. Its pages are stored as soon as they are
 * made. A draft has no events, and the Library list, the search and the document screen do not
 * show it. At most one draft exists.
 */
export type Draft = { id: string; createdAt: Date; pages: DraftPage[] };

/** The stored file names of a page. The thumbnail name comes from `imageFile`. */
export type DraftPageFiles = Pick<Page, "imageFile" | "originalFile">;

/** The writes and the reads of the open batch. A change of a draft writes no event. */
export type DraftStore = {
  /** Gives the draft with its pages in their order, or `null` when no batch is open. */
  findDraft(): Promise<Draft | null>;
  /** Writes a new draft and its first page in one transaction. Fails when a draft exists. */
  createDraft(document: NewDocument, page: DraftPageData, source: CaptureSource): Promise<void>;
  /** Adds a page after the last page of the draft. Fails when the document is not the draft. */
  addDraftPage(documentId: string, page: DraftPageData, source: CaptureSource): Promise<void>;
  /**
   * Makes the draft a saved document, in one transaction: reads the draft and its pages, clears the
   * draft flag and appends the events that `eventsFor` makes from that draft. Thus the events
   * always agree with the pages that the transaction saves. `eventsFor` must not call a port.
   * Fails when the document is not the draft.
   */
  saveDraft(
    documentId: string,
    eventsFor: (draft: Draft) => readonly [DocumentEvent, ...DocumentEvent[]],
  ): Promise<void>;
  /**
   * Removes the draft and its pages, in one transaction, and gives the stored file names of the
   * removed pages. Gives an empty list, and removes nothing, when the document is not the draft.
   * The caller removes the page files after this.
   */
  discardDraft(documentId: string): Promise<DraftPageFiles[]>;
  /**
   * Changes the row of the page with the id of `page` in the draft, in one transaction, and gives
   * the stored file names that the row had before. The page keeps its place. The caller removes
   * the old files that the new page does not use, after this. Fails when the document is not the
   * draft or the page is not in it.
   */
  replaceDraftPage(
    documentId: string,
    page: DraftPageData,
    source: CaptureSource,
  ): Promise<DraftPageFiles>;
  /**
   * Deletes the page from the draft and numbers the other pages again with no gap, in one
   * transaction, and gives the stored file names of the deleted page. With its last page, the
   * draft goes too. Gives `null`, and deletes nothing, when the document is not the draft or the
   * page is not in it. The caller removes the page files after this.
   */
  deleteDraftPage(documentId: string, pageId: string): Promise<DraftPageFiles | null>;
  /**
   * Writes a new order of the pages of the draft, in one transaction. `pageIds` must have each page
   * of the draft one time. Fails, and changes nothing, when the document is not the draft or the
   * list is not correct.
   */
  reorderDraftPages(documentId: string, pageIds: readonly string[]): Promise<void>;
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

/** The size of an encrypted page file on the disk. A missing file has size zero. */
export type PageFileSizes = {
  size(name: string): Promise<number>;
};
