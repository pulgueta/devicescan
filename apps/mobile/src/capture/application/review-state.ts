import { moveItem } from "../domain/page-order";
import type { BatchPage } from "./batch";

// The rules of a drag in the strip, for the ui folder (it does not import the domain).
export { dropIndex, slotAfterMove } from "../domain/page-order";

// The plain state of the review screen. A deleted page is hidden at once, and the delete is
// committed later (when the undo message goes, or before the next change). Thus the person can
// undo it.

/**
 * The page that the review shows, and the page that the person deleted but did not commit yet.
 * `selectedId` is `undefined` for the first page.
 */
export type ReviewState = { selectedId: string | undefined; hiddenId: string | null };

export const REVIEW_AT_START: ReviewState = { selectedId: undefined, hiddenId: null };

/** What the review screen shows for the pages of the batch and the state. */
export type ReviewView = {
  /** The pages that show, in their order: all pages but the hidden page. */
  visible: BatchPage[];
  /** The place of the page in `visible`, from 0. */
  index: number;
  /** The page that the review shows. `undefined` when no page shows. */
  page: BatchPage | undefined;
  /** For example "Page 2 of 5". */
  label: string;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  /** A rotation makes the page again from its original photo. */
  canRotate: boolean;
  /** A crop also makes the page again from its original photo. */
  canCrop: boolean;
  /**
   * The page has no outline that the detector found, and a crop is possible: the review asks for a
   * crop (Q20). The mark of the thumbnail does not use this value.
   */
  needsCrop: boolean;
  /** The warning for the selected photo, after the person sets any missing edges. */
  qualityWarning: string | undefined;
  /** Save needs one page or more. */
  canSave: boolean;
};

/** For example "Page 2 of 5". `index` is from 0. */
export function pageLabel(index: number, count: number) {
  return `Page ${index + 1} of ${count}`;
}

const QUALITY_WARNINGS = {
  blur: {
    issue: "The page is not sharp.",
    action: "Hold the phone still and try again.",
  },
  glare: {
    issue: "Light reflects on the page.",
    action: "Move the phone or the light, then try again.",
  },
  both: {
    issue: "The page is not sharp and light reflects on it.",
    action: "Hold the phone still, move away from the light, and try again.",
  },
};

/** The missing edges have priority on the strip and in the review (Q20, Q31). */
export function qualityMessage(page: BatchPage) {
  if (page.noOutlineFound || !page.quality || page.quality === "kept") return undefined;
  return QUALITY_WARNINGS[page.quality];
}

/** The label of the thumbnail tells the screen reader what its mark means. */
export function tileLabel(page: BatchPage, index: number, count: number) {
  const label = pageLabel(index, count);
  if (page.noOutlineFound) return `${label}. The app did not find the page edges.`;
  const warning = qualityMessage(page);
  return warning ? `${label}. ${warning.issue}` : label;
}

/** Where a new page comes from: the camera in batch mode or in single mode, or a retake. */
export type PageFlow = "batch" | "single" | "retake";

/**
 * True when the crop editor opens at once on the review after the new page (Q20): the detector
 * found no page in the photo, and the flow ends in the review (single mode, or a retake). In batch
 * mode the camera continues, and only the mark and the message of the review show.
 */
export function opensCropAtOnce(flow: PageFlow, page: BatchPage | undefined) {
  return flow !== "batch" && page?.noOutlineFound === true;
}

/** The label of the page in `pages`, for example "Page 2 of 5". `undefined` when it is not there. */
export function pageLabelOf(pages: readonly BatchPage[], pageId: string) {
  const index = pages.findIndex((page) => page.id === pageId);
  return index === -1 ? undefined : pageLabel(index, pages.length);
}

export function reviewView(pages: readonly BatchPage[], state: ReviewState): ReviewView {
  const visible = pages.filter((page) => page.id !== state.hiddenId);
  const index = Math.max(
    0,
    visible.findIndex((page) => page.id === state.selectedId),
  );
  const page = visible[index];
  const warning = page && qualityMessage(page);
  return {
    visible,
    index,
    page,
    label: pageLabel(index, visible.length),
    canMoveLeft: page !== undefined && index > 0,
    canMoveRight: page !== undefined && index < visible.length - 1,
    canRotate: page?.hasOriginal === true,
    canCrop: page?.hasOriginal === true,
    needsCrop: page?.noOutlineFound === true && page.hasOriginal,
    qualityWarning: warning ? `${warning.issue} ${warning.action}` : undefined,
    canSave: visible.length > 0,
  };
}

/**
 * Hides the page until the delete is committed or undone. The review then shows the page that
 * takes its place, or the page before it when it was the last page.
 */
export function hidePage(
  pages: readonly BatchPage[],
  state: ReviewState,
  pageId: string,
): ReviewState {
  const visible = reviewView(pages, state).visible;
  const index = visible.findIndex((page) => page.id === pageId);
  const rest = visible.filter((page) => page.id !== pageId);
  const next = rest[Math.min(Math.max(index, 0), rest.length - 1)];
  return { selectedId: next?.id, hiddenId: pageId };
}

/** Shows the hidden page again, and selects it. */
export function undoHide(state: ReviewState): ReviewState {
  if (state.hiddenId === null) return state;
  return { selectedId: state.hiddenId, hiddenId: null };
}

/**
 * The pages in the order of a drag that is not stored yet: the page `pageId` at the place `to`
 * among the pages that show. The hidden page does not show and has no place in the drag; it goes
 * to the end. Gives the pages in their order when the page or the place is not there.
 */
export function dropPage(
  pages: readonly BatchPage[],
  state: ReviewState,
  pageId: string,
  to: number,
): BatchPage[] {
  const { visible } = reviewView(pages, state);
  const moved = moveItem(
    visible,
    visible.findIndex((page) => page.id === pageId),
    to,
  );
  if (moved === null) return [...pages];
  return [...moved, ...pages.filter((page) => page.id === state.hiddenId)];
}
