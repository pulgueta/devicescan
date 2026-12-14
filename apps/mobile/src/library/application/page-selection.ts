import type { DocumentPage } from "./document-detail";

type Page = Pick<DocumentPage, "id" | "hasOriginal">;

export function pageSelection(pages: readonly Page[], selectedId: string | undefined) {
  const index = Math.max(
    0,
    pages.findIndex((page) => page.id === selectedId),
  );
  return {
    index,
    pageId: pages[index]?.id,
    canCrop: pages[index]?.hasOriginal ?? false,
    canFilter: pages.length > 0 && pages.every((page) => page.hasOriginal),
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
