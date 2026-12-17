import type { ImagePipeline, Quad, Segment } from "@/imaging/application/ports";
import { removeEach } from "@/shared/application/remove-each";

import { isValidQuad, minimumSide } from "../domain/crop-quad";
import type { Size } from "../domain/crop-quad";
import type { Rotation } from "../domain/page-rotation";
import { pageWithOriginal, renderBatchPage } from "./render-page";
import type { PageWithOriginal, RenderPageDeps } from "./render-page";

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

export type CropPageDeps = RenderPageDeps & {
  pipeline: Pick<ImagePipeline, "prepareCrop">;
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

/**
 * Gives what the crop editor needs for a page of the open batch (`CropStart`). The original photo
 * is decrypted into the work folder, the pipeline writes the display copy there, and the copy goes
 * into memory as a data URI. The two plain files are always removed, also when a step fails. Fails
 * when the page is not in the open batch or has no original photo.
 */
export async function openCrop(
  deps: CropPageDeps,
  documentId: string,
  pageId: string,
): Promise<CropStart> {
  return prepareCrop(deps, await pageWithOriginal(deps.drafts, documentId, pageId));
}

export async function prepareCrop(
  deps: Omit<CropPageDeps, "drafts">,
  page: PageWithOriginal,
): Promise<CropStart> {
  const { pipeline, workFiles, pageFiles, newId, toDataUri } = deps;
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

export function checkCrop(quad: Quad, source: Size) {
  if (!isValidQuad(quad, source, minimumSide(source))) {
    throw new Error("The crop corners are not valid in the photo.");
  }
}

/** Sets the crop in the upright photo. Keep the turn and clear the missing outline mark. */
export async function cropBatchPage(
  deps: RenderPageDeps,
  documentId: string,
  pageId: string,
  quad: Quad,
  source: Size,
): Promise<void> {
  checkCrop(quad, source);
  const { noOutlineFound: _cleared, ...page } = await pageWithOriginal(
    deps.drafts,
    documentId,
    pageId,
  );
  await renderBatchPage(deps, documentId, { ...page, cropQuad: quad }, "crop");
}
