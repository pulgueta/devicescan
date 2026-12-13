import type { ImagePipeline, Quad, Segment, WorkFiles } from "@/imaging/application/ports";
import { newPageFileNames } from "@/library/application/page-file-names";
import type { DraftPage, DraftPageFiles, DraftStore, PageFiles } from "@/library/application/ports";
import type { Page } from "@/library/domain/page";

import { isValidQuad, minimumSide } from "../domain/crop-quad";
import type { Size } from "../domain/crop-quad";
import { rotatedQuad } from "../domain/page-rotation";
import type { Rotation } from "../domain/page-rotation";
import { filesNotIn, removeEach } from "./batch";

// The rules of the crop editor, for the ui folder (it does not import the domain).
export { fullQuad, minimumSide } from "../domain/crop-quad";
export type { Point, Quad as CropCorners, Size } from "../domain/crop-quad";
export {
  dragHandle,
  handlePoint,
  nearestHandle,
  sameQuad,
  TOUCH_RADIUS,
} from "../domain/crop-handles";
export { MAGNIFIER_DIAMETER, magnifierShift, magnifierSide } from "../domain/crop-magnifier";
export type { Segment } from "../domain/crop-snap";
export {
  CORNER_MOVES,
  HANDLE_ORDER,
  STEP_REFUSED,
  handleHint,
  handleLabel,
  handleValueText,
} from "../domain/crop-speech";
export { HANDLE_STEPS, stepHandle } from "../domain/crop-step";
export type { HandleStep } from "../domain/crop-step";
export { quadToSource, quadToView, segmentsToView, shownRect } from "../domain/crop-view";
export type { Rect } from "../domain/crop-view";
export { polygonPoints } from "../domain/frame-outline";
export type { Rotation } from "../domain/page-rotation";

export type CropPageDeps = {
  pipeline: Pick<ImagePipeline, "process" | "resize" | "prepareCrop">;
  /** The work folder, with a write for the plain copy of the original photo. */
  workFiles: WorkFiles & { write(name: string, bytes: Uint8Array): Promise<void> };
  pageFiles: Pick<PageFiles, "read" | "write" | "remove">;
  drafts: Pick<DraftStore, "findDraft" | "replaceDraftPage">;
  /** Gives a new unique id. */
  newId: () => string;
  /** Makes a `data:` URI from the bytes of a JPEG file. */
  toDataUri: (bytes: Uint8Array) => string;
};

/**
 * What the crop editor needs for a page. `pictureUri` is the display copy of the original photo (a
 * long edge of 2048 pixels or less). The other values are in pixels of the upright source photo:
 * `segments` and `outline` come from the classic detector (`outline` only when it is a valid crop
 * in the photo), `quad` is the stored crop of the page
 * (for a page with `noOutlineFound`, the full photo). The editor starts from `quad`: on iOS the
 * page can come from another detector than `outline`.
 */
export type CropStart = {
  pictureUri: string;
  source: Size;
  segments: Segment[];
  outline: Quad | null;
  quad: Quad;
  rotation: Rotation;
  noOutlineFound: boolean;
};

/**
 * True when Apply has work to do: the crop changed, or the page has no outline that the detector
 * found. A person who applies the full photo of such a page sets the crop, thus the record that no
 * outline was found goes.
 */
export function applyHasWork(edit: { isChanged: boolean; noOutlineFound: boolean }): boolean {
  return edit.isChanged || edit.noOutlineFound;
}

// The long edge of the display copy, in pixels (T9).
const DISPLAY_EDGE = 2048;
// The long edge of a thumbnail in the Library, in pixels (as in `import-photo.ts`).
const THUMBNAIL_EDGE = 400;

/** Gives the page of the open batch that has an original photo, or fails. */
async function pageWithOriginal(
  drafts: Pick<DraftStore, "findDraft">,
  documentId: string,
  pageId: string,
): Promise<DraftPage & { originalFile: string }> {
  const draft = await drafts.findDraft();
  const found = draft?.id === documentId ? draft.pages.find((page) => page.id === pageId) : null;
  if (!found) throw new Error(`The page ${pageId} is not in the open batch.`);
  const { originalFile } = found;
  if (originalFile === null) {
    throw new Error(`The page ${pageId} has no original photo. The app cannot make it again.`);
  }
  return { ...found, originalFile };
}

/**
 * Gives what the crop editor needs for a page of the open batch (`CropStart`). The original photo
 * is decrypted into the work folder, the pipeline writes the display copy there, and the copy goes
 * into memory as a data URI. The two plain files are always removed, also when a step fails. Fails
 * when the page is not in the open batch or has no original photo.
 */
export async function openCrop(
  deps: Pick<
    CropPageDeps,
    "pipeline" | "workFiles" | "pageFiles" | "drafts" | "newId" | "toDataUri"
  >,
  documentId: string,
  pageId: string,
): Promise<CropStart> {
  const { pipeline, workFiles, pageFiles, drafts, newId, toDataUri } = deps;
  const page = await pageWithOriginal(drafts, documentId, pageId);
  const job = newId();
  const originalWork = `${job}-original`;
  const displayWork = `${job}-display.jpg`;

  try {
    await workFiles.write(originalWork, await pageFiles.read(page.originalFile));
    const aid = await pipeline.prepareCrop(
      workFiles.path(originalWork),
      workFiles.path(displayWork),
      DISPLAY_EDGE,
    );
    const source = { width: aid.sourceWidth, height: aid.sourceHeight };
    const { outline } = aid;
    return {
      pictureUri: toDataUri(await workFiles.read(displayWork)),
      source,
      segments: aid.segments,
      // An outline that is not a valid crop would make each Apply fail.
      outline: outline && isValidQuad(outline, source, minimumSide(source)) ? outline : null,
      quad: page.cropQuad,
      rotation: page.rotation,
      noOutlineFound: page.noOutlineFound === true,
    };
  } finally {
    await removeEach([originalWork, displayWork], (name) => workFiles.remove(name));
  }
}

/**
 * Sets the crop of a page of the open batch to `quad` (pixels of the upright source photo of
 * `source` size, in the first corner order) and makes the page again from its original photo, in
 * the steps of `rotateBatchPage`: the pipeline gets the corners shifted by the turn of the page
 * (`rotatedQuad`), thus the page pixels are turned as before. Then a new thumbnail, new page files
 * with new names, and one transaction changes the row: the new crop, the same turn, and no record
 * that no outline was found. The original photo keeps its file. The old page file and thumbnail are
 * removed only after the commit.
 *
 * When a step fails, the old page and its files stay, and the new page files of this call are
 * removed. The plain files of this call in the work folder are always removed. Fails before any
 * file work when `quad` is not valid in the photo (`isValidQuad`), and when the page is not in the
 * open batch or has no original photo. No event is written.
 */
export async function cropBatchPage(
  deps: Pick<CropPageDeps, "pipeline" | "workFiles" | "pageFiles" | "drafts" | "newId">,
  documentId: string,
  pageId: string,
  quad: Quad,
  source: Size,
): Promise<void> {
  const { pipeline, workFiles, pageFiles, drafts, newId } = deps;
  if (!isValidQuad(quad, source, minimumSide(source))) {
    throw new Error("The crop corners are not valid in the photo.");
  }
  const {
    source: pageSource,
    noOutlineFound: _cleared,
    ...page
  } = await pageWithOriginal(drafts, documentId, pageId);

  const job = newId();
  const originalWork = `${job}-original`;
  const pageWork = `${job}-page.jpg`;
  const thumbnailWork = `${job}-thumbnail.jpg`;
  const written: string[] = [];
  let replaced: { old: DraftPageFiles; page: Page };

  try {
    await workFiles.write(originalWork, await pageFiles.read(page.originalFile));
    const run = await pipeline.process(
      workFiles.path(originalWork),
      rotatedQuad(quad, page.rotation),
      workFiles.path(pageWork),
    );
    await pipeline.resize(workFiles.path(pageWork), workFiles.path(thumbnailWork), THUMBNAIL_EDGE);

    const { imageFile, thumbnailFile } = newPageFileNames(newId);
    const files: [name: string, workName: string][] = [
      [imageFile, pageWork],
      [thumbnailFile, thumbnailWork],
    ];
    for (const [name, workName] of files) {
      // oxlint-disable-next-line no-await-in-loop -- One write at a time: a failure stops the next write, and one plain file is in memory at a time.
      await pageFiles.write(name, await workFiles.read(workName));
      written.push(name);
    }

    const cropped = { ...page, imageFile, cropQuad: quad, width: run.width, height: run.height };
    replaced = {
      old: await drafts.replaceDraftPage(documentId, cropped, pageSource),
      page: cropped,
    };
  } catch (error) {
    await removeEach(written, (name) => pageFiles.remove(name));
    throw error;
  } finally {
    await removeEach([originalWork, pageWork, thumbnailWork], (name) => workFiles.remove(name));
  }
  // After the commit: the old page file and thumbnail. The original photo stays in use.
  await removeEach(filesNotIn(replaced.old, replaced.page), (name) => pageFiles.remove(name));
}
