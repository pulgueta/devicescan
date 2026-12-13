import { thumbnailFileOf } from "@/library/application/page-file-names";
import type { DraftStore, PageFiles } from "@/library/application/ports";

import { batchSource } from "../domain/batch-source";

// The open batch of the scan screen (Q19). It is a draft document: each page is stored (the
// encrypted files and a row) as soon as it is made (`addPageToBatch` in `import-photo.ts`). Thus an
// interrupted batch keeps its pages. Save makes the draft a document with its first events.

/** A page of the batch, for the strip and the review screen. */
export type BatchPage = { id: string; imageFile: string; thumbnailFile: string };

/** The open batch: the draft document and its pages in their order. */
export type Batch = { documentId: string; pages: BatchPage[] };

/** Runs each clean-up step, also when a step fails. A clean-up failure must not hide the first error. */
export async function removeEach(
  names: readonly string[],
  remove: (name: string) => Promise<void>,
) {
  for (const name of names) {
    // oxlint-disable-next-line no-await-in-loop -- One step at a time, in the order of the writes.
    await remove(name).catch(() => undefined);
  }
}

/** Gives the open batch, or `null` when no batch is open. */
export async function openBatch(deps: {
  drafts: Pick<DraftStore, "findDraft">;
}): Promise<Batch | null> {
  const draft = await deps.drafts.findDraft();
  if (draft === null) return null;
  return {
    documentId: draft.id,
    pages: draft.pages.map((page) => ({
      id: page.id,
      imageFile: page.imageFile,
      thumbnailFile: thumbnailFileOf(page.imageFile),
    })),
  };
}

/**
 * Saves the open batch as a document, in one transaction: the draft flag goes, and the events
 * `captured` (at the start of the batch, with the page count and the source), `processed` and
 * `encrypted` (at the save) are appended. The page count and the source come from the pages that
 * the transaction saves. Fails when `documentId` is not the open batch.
 */
export async function saveBatch(
  deps: { drafts: Pick<DraftStore, "saveDraft">; now: () => Date },
  documentId: string,
): Promise<void> {
  const savedAt = deps.now();
  await deps.drafts.saveDraft(documentId, (draft) => [
    {
      kind: "captured",
      documentId,
      occurredAt: draft.createdAt,
      pageCount: draft.pages.length,
      source: batchSource(draft.pages.map((page) => page.source)),
    },
    // No shadow removal (F29) and no text recognition (M2) exist yet. Thus the event has no word
    // count.
    { kind: "processed", documentId, occurredAt: savedAt, shadowsRemoved: false },
    { kind: "encrypted", documentId, occurredAt: savedAt },
  ]);
}

/**
 * Removes the open batch: first its rows, then the page files of the pages that the store removed
 * with the rows. Removes nothing when `documentId` is not the open batch. When the rows are not
 * removed, no file is removed.
 */
export async function discardBatch(
  deps: {
    drafts: Pick<DraftStore, "discardDraft">;
    pageFiles: Pick<PageFiles, "remove">;
  },
  documentId: string,
): Promise<void> {
  const removed = await deps.drafts.discardDraft(documentId);
  await removeEach(
    removed
      .flatMap((page) => [page.imageFile, page.originalFile, thumbnailFileOf(page.imageFile)])
      // A page has no original after the person deletes the originals.
      .filter((name) => name !== null),
    (name) => deps.pageFiles.remove(name),
  );
}
