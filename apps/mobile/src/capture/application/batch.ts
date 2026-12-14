import type { PipelineRun } from "@/imaging/application/ports";
import { thumbnailFileOf } from "@/library/application/page-file-names";
import type {
  DraftPageFiles,
  DraftStore,
  PageFiles,
  PageQuality,
} from "@/library/application/ports";
import type { PageFilter } from "@/library/domain/page";

import { batchSource } from "../domain/batch-source";
import { moveItem } from "../domain/page-order";

// The open batch of the scan screen (Q19). It is a draft document: each page is stored (the
// encrypted files and a row) as soon as it is made (`addPageToBatch` in `import-photo.ts`). Thus an
// interrupted batch keeps its pages. Save makes the draft a document with its first events.

/**
 * A page of the batch, for the strip and the review screen. `hasOriginal` is false after the person
 * deletes the originals: the app then cannot make the page again (for example to rotate it).
 * `noOutlineFound` is true when the detector found no page in the photo and the person did not set
 * the crop yet (Q20).
 */
export type BatchPage = {
  id: string;
  imageFile: string;
  thumbnailFile: string;
  filter: PageFilter;
  filterIntensity: number;
  hasOriginal: boolean;
  noOutlineFound: boolean;
  quality?: PageQuality;
};

/** Use the crop before the filter. A new photo has no decision from an earlier photo. */
export function photoQuality({ blurry, glare }: PipelineRun): Pick<BatchPage, "quality"> {
  if (blurry) return { quality: glare ? "both" : "blur" };
  return glare ? { quality: "glare" } : {};
}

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
    pages: draft.pages.map((page) => {
      const item: BatchPage = {
        id: page.id,
        imageFile: page.imageFile,
        thumbnailFile: thumbnailFileOf(page.imageFile),
        filter: page.filter,
        filterIntensity: page.filterIntensity,
        hasOriginal: page.originalFile !== null,
        noOutlineFound: page.noOutlineFound === true,
      };
      if (page.quality) item.quality = page.quality;
      return item;
    }),
  };
}

/** Keep only the photo that the person saw. A retake keeps the page id but changes the file. */
export async function keepBatchPage(
  drafts: Pick<DraftStore, "findDraft" | "replaceDraftPage">,
  documentId: string,
  selected: BatchPage,
) {
  const draft = await drafts.findDraft();
  const page = draft?.id === documentId ? draft.pages.find((p) => p.id === selected.id) : undefined;
  if (!page || page.imageFile !== selected.imageFile) return;
  if (!page.quality || page.quality === "kept" || page.noOutlineFound) return;
  const { source, ...data } = page;
  await drafts.replaceDraftPage(documentId, { ...data, quality: "kept" }, source);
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
  await removeEach(removed.flatMap(storedFiles), (name) => deps.pageFiles.remove(name));
}

/** The three encrypted files of a stored page: the page, the original photo and the thumbnail. */
export function storedFiles(page: DraftPageFiles): string[] {
  return (
    [page.imageFile, page.originalFile, thumbnailFileOf(page.imageFile)]
      // A page has no original after the person deletes the originals.
      .filter((name) => name !== null)
  );
}

/** The stored files of the old row of a page that the new row does not use. */
export function filesNotIn(old: DraftPageFiles, page: DraftPageFiles): string[] {
  const kept = new Set(storedFiles(page));
  return storedFiles(old).filter((name) => !kept.has(name));
}

/**
 * Deletes a page of the open batch: first its row (the other pages get new numbers, and the last
 * page takes the draft with it), then the page files of the row that the store deleted. Deletes
 * nothing when the page is not in the open batch. When the row is not deleted, no file is removed.
 * No event is written.
 */
export async function deleteBatchPage(
  deps: {
    drafts: Pick<DraftStore, "deleteDraftPage">;
    pageFiles: Pick<PageFiles, "remove">;
  },
  documentId: string,
  pageId: string,
): Promise<void> {
  const removed = await deps.drafts.deleteDraftPage(documentId, pageId);
  if (removed === null) return;
  await removeEach(storedFiles(removed), (name) => deps.pageFiles.remove(name));
}

/**
 * Moves a page of the open batch `offset` places (-1 to the left, 1 to the right). Fails, and
 * changes nothing, when the page is not in the open batch or cannot move to that place. No event is
 * written.
 */
export async function moveBatchPage(
  deps: { drafts: Pick<DraftStore, "findDraft" | "reorderDraftPages"> },
  documentId: string,
  pageId: string,
  offset: number,
): Promise<void> {
  const draft = await deps.drafts.findDraft();
  const pageIds = draft?.id === documentId ? draft.pages.map((page) => page.id) : [];
  const from = pageIds.indexOf(pageId);
  if (from === -1) throw new Error(`The page ${pageId} is not in the open batch.`);
  const order = moveItem(pageIds, from, from + offset);
  if (order === null) throw new Error(`The page ${pageId} cannot move to that place.`);
  await deps.drafts.reorderDraftPages(documentId, order);
}
