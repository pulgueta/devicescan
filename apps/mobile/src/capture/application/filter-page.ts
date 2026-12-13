import { IMAGE_FILTERS } from "@/imaging/application/ports";
import type { PageFilter } from "@/library/domain/page";

import { pageWithOriginal, renderBatchPage } from "./render-page";
import type { RenderPageDeps } from "./render-page";

// Each pipeline filter must be a page filter. The call to includes checks the other direction.
const filters = IMAGE_FILTERS satisfies readonly PageFilter[];

/** Changes the filter of a draft page. Keep the crop and the turn of the page. */
export async function filterBatchPage(
  deps: RenderPageDeps,
  documentId: string,
  pageId: string,
  filter: PageFilter,
  intensity: number,
): Promise<void> {
  if (!filters.includes(filter)) throw new Error(`${filter} is not a valid filter.`);
  if (!Number.isFinite(intensity) || intensity < 0 || intensity > 1) {
    throw new Error("The filter intensity must be from 0 to 1.");
  }

  const page = await pageWithOriginal(deps.drafts, documentId, pageId);
  if (page.filter === filter && page.filterIntensity === intensity) return;
  await renderBatchPage(deps, documentId, { ...page, filter, filterIntensity: intensity });
}
