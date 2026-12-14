import { IMAGE_FILTERS } from "@/imaging/application/ports";
import type { PageFilter } from "@/library/domain/page";

import { pageWithOriginal, renderBatchPage, requireOriginal } from "./render-page";
import type { PageWithOriginal, RenderPageDeps } from "./render-page";

// Each pipeline filter must be a page filter. The call to includes checks the other direction.
const filters = IMAGE_FILTERS satisfies readonly PageFilter[];

export function checkFilter(filter: PageFilter, intensity: number): void {
  if (!filters.includes(filter)) throw new Error(`${filter} is not a valid filter.`);
  if (!Number.isFinite(intensity) || intensity < 0 || intensity > 1) {
    throw new Error("The filter intensity must be from 0 to 1.");
  }
}

/** Changes the filter of a draft page. Keep the crop and the turn of the page. */
export async function filterBatchPage(
  deps: RenderPageDeps,
  documentId: string,
  pageId: string,
  filter: PageFilter,
  intensity: number,
): Promise<void> {
  checkFilter(filter, intensity);
  const page = await pageWithOriginal(deps.drafts, documentId, pageId);
  await applyPageFilter(deps, documentId, page, filter, intensity);
}

/**
 * Change the pages in order. Stop at the first failure and keep the changes to earlier pages.
 * The batch queue prevents other edits until this call ends.
 */
export async function filterBatch(
  deps: RenderPageDeps,
  documentId: string,
  filter: PageFilter,
  intensity: number,
): Promise<void> {
  checkFilter(filter, intensity);
  const draft = await deps.drafts.findDraft();
  if (draft?.id !== documentId) throw new Error("The document is not the open batch.");
  for (const page of draft.pages) {
    // oxlint-disable-next-line no-await-in-loop -- Do not start the next page if this one fails.
    await applyPageFilter(deps, documentId, requireOriginal(page), filter, intensity);
  }
}

async function applyPageFilter(
  deps: RenderPageDeps,
  documentId: string,
  page: PageWithOriginal,
  filter: PageFilter,
  intensity: number,
): Promise<void> {
  if (page.filter === filter && page.filterIntensity === intensity) return;
  await renderBatchPage(deps, documentId, { ...page, filter, filterIntensity: intensity });
}
