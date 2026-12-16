import type { DocumentStore } from "@/library/application/ports";
import type { PageFilter } from "@/library/domain/page";

import { checkCrop, prepareCrop } from "./crop-page";
import type { CropCorners, CropPageDeps, Size } from "./crop-page";
import { checkFilter, filterPages } from "./filter-page";
import type { PageShadow } from "./filter-page";
import { prepareFilterPreview } from "./filter-preview";
import type { PreviewDeps } from "./filter-preview";
import { renderPage, requireOriginal } from "./render-page";
import type { PageWithOriginal, RenderDeps } from "./render-page";

type PageReader = Pick<DocumentStore, "pagesOf">;
type EditDeps = RenderDeps & { documents: Pick<DocumentStore, "pagesOf" | "replaceDocumentPage"> };

function renderDocumentPage(deps: EditDeps, documentId: string, page: PageWithOriginal) {
  return renderPage(deps, page, (next) => deps.documents.replaceDocumentPage(documentId, next));
}

export async function documentPageWithOriginal(
  store: PageReader,
  documentId: string,
  pageId: string,
) {
  const page = (await store.pagesOf(documentId)).find((item) => item.id === pageId);
  if (!page) throw new Error(`The page ${pageId} is not in the document ${documentId}.`);
  return requireOriginal(page);
}

export async function openDocumentCrop(
  deps: Omit<CropPageDeps, "drafts"> & { documents: PageReader },
  documentId: string,
  pageId: string,
) {
  return prepareCrop(deps, await documentPageWithOriginal(deps.documents, documentId, pageId));
}

export async function cropDocumentPage(
  deps: EditDeps,
  documentId: string,
  pageId: string,
  quad: CropCorners,
  source: Size,
) {
  checkCrop(quad, source);
  const { noOutlineFound: _cleared, ...page } = await documentPageWithOriginal(
    deps.documents,
    documentId,
    pageId,
  );
  await renderDocumentPage(deps, documentId, { ...page, cropQuad: quad });
}

export async function openDocumentFilterPreview(
  deps: PreviewDeps & { documents: PageReader },
  documentId: string,
  pageId: string,
) {
  const page = await documentPageWithOriginal(deps.documents, documentId, pageId);
  return prepareFilterPreview(deps, documentId, page);
}

export async function filterDocument(
  deps: EditDeps,
  documentId: string,
  filter: PageFilter,
  intensity: number,
  shadow: PageShadow,
) {
  checkFilter(filter, intensity);
  const pages = await deps.documents.pagesOf(documentId);
  if (pages.length === 0) throw new Error(`The document ${documentId} has no saved pages.`);
  await filterPages(pages, filter, intensity, shadow, (next) =>
    renderDocumentPage(deps, documentId, next),
  );
}
