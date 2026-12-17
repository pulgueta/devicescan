import type { DocumentPage } from "./document-detail";

type Page = Pick<DocumentPage, "id" | "hasOriginal">;
const NO_ORIGINAL = "Not available. The original photo of this page is deleted.";

export function pageSelection(pages: readonly Page[], selectedId: string | undefined) {
  const index = Math.max(
    0,
    pages.findIndex((page) => page.id === selectedId),
  );
  const canCrop = pages[index]?.hasOriginal ?? false;
  const canFilter = pages.length > 0 && pages.every((page) => page.hasOriginal);
  return {
    index,
    pageId: pages[index]?.id,
    canCrop,
    canFilter,
    cropHint: pages.length && !canCrop ? NO_ORIGINAL : undefined,
    filterHint: pages.length && !canFilter ? NO_ORIGINAL : undefined,
    position: pages.length ? position(index, pages.length) : "",
    previous: index > 0 ? index - 1 : null,
    next: index + 1 < pages.length ? index + 1 : null,
  };
}

function position(index: number, count: number) {
  return `${index + 1} of ${count}`;
}

export function pageLabel(index: number, count: number) {
  return `Page ${position(index, count)}`;
}
