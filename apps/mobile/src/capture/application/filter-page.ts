import { IMAGE_FILTERS } from "@/imaging/application/ports";
import type { Page, PageFilter } from "@/library/domain/page";

import { pageWithOriginal, renderBatchPage, requireOriginal } from "./render-page";
import type { PageWithOriginal, RenderPageDeps } from "./render-page";

// Each pipeline filter must be a page filter. The call to includes checks the other direction.
const filters = IMAGE_FILTERS satisfies readonly PageFilter[];

/** The shadow setting applies only to the page in the preview. */
export type PageShadow = { pageId: string; removeShadows: boolean };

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
  const shadow = { pageId, removeShadows: page.removeShadows };
  await filterPages([page], filter, intensity, shadow, (next) =>
    renderBatchPage(deps, documentId, next, "filter"),
  );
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
  shadow: PageShadow,
): Promise<void> {
  checkFilter(filter, intensity);
  const draft = await deps.drafts.findDraft();
  if (draft?.id !== documentId) throw new Error("The document is not the open batch.");
  await filterPages(draft.pages, filter, intensity, shadow, (next) =>
    renderBatchPage(deps, documentId, next, "filter"),
  );
}

export async function filterPages<P extends Page>(
  pages: readonly P[],
  filter: PageFilter,
  intensity: number,
  shadow: PageShadow,
  render: (next: PageWithOriginal<P>) => Promise<void>,
): Promise<void> {
  if (!pages.some((page) => page.id === shadow.pageId)) {
    throw new Error(`The document has no page ${shadow.pageId}.`);
  }
  for (const page of pages) {
    if (page.isPdf) continue;
    const removeShadows = page.id === shadow.pageId ? shadow.removeShadows : page.removeShadows;
    if (
      page.filter === filter &&
      page.filterIntensity === intensity &&
      page.removeShadows === removeShadows
    ) {
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop -- Do not start the next page if this one fails.
    await render({ ...requireOriginal(page), filter, filterIntensity: intensity, removeShadows });
  }
}
