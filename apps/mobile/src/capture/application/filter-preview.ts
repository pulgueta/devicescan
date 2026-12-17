import type { ImagePipeline, WorkFiles } from "@/imaging/application/ports";
import type { PageFilter } from "@/library/domain/page";
import { removeEach } from "@/shared/application/remove-each";

import { rotatedQuad } from "../domain/page-rotation";
import { checkFilter } from "./filter-page";
import { pageWithOriginal } from "./render-page";
import type { PageWithOriginal, RenderPageDeps } from "./render-page";

const PREVIEW_EDGE = 1280;

export type FilterPreview = {
  documentId: string;
  pageId: string;
  baseName: string;
  filter: PageFilter;
  filterIntensity: number;
  removeShadows: boolean;
};

export type PdfFilterPanel = { message: string; settings: null; picture: null };

export type PreviewDeps = Pick<RenderPageDeps, "pageFiles" | "workFiles" | "newId"> & {
  pipeline: Pick<ImagePipeline, "preparePreview">;
};

/** Make the base once from the original photo. Only the base stays until close. */
export async function openFilterPreview(
  deps: PreviewDeps & Pick<RenderPageDeps, "drafts">,
  documentId: string,
  pageId: string,
): Promise<FilterPreview | PdfFilterPanel> {
  const page = await pageWithOriginal(deps.drafts, documentId, pageId);
  return prepareFilterPreview(deps, documentId, page);
}

export async function prepareFilterPreview(
  deps: PreviewDeps,
  documentId: string,
  page: PageWithOriginal,
): Promise<FilterPreview | PdfFilterPanel> {
  if (page.isPdf) return { message: "PDF pages keep their look.", settings: null, picture: null };
  const { pageFiles, workFiles, pipeline, newId } = deps;
  const job = newId();
  const original = `${job}-original`;
  const baseName = `${job}-base.jpg`;
  let ready = false;
  try {
    await workFiles.write(original, await pageFiles.read(page.originalFile));
    await pipeline.preparePreview(
      workFiles.path(original),
      rotatedQuad(page.cropQuad, page.rotation),
      workFiles.path(baseName),
      PREVIEW_EDGE,
    );
    ready = true;
    return {
      documentId,
      pageId: page.id,
      baseName,
      filter: page.filter,
      filterIntensity: page.filterIntensity,
      removeShadows: page.removeShadows,
    };
  } finally {
    await removeEach(ready ? [original] : [original, baseName], (name) => workFiles.remove(name));
  }
}

/** Each call reads the same base and removes its own output before it gives the bytes. */
export async function renderFilterPreview(
  deps: {
    pipeline: Pick<ImagePipeline, "previewFilter">;
    workFiles: WorkFiles;
    newId: () => string;
  },
  handle: FilterPreview,
  filter: PageFilter,
  intensity: number,
  removeShadows: boolean,
) {
  const start = performance.now();
  checkFilter(filter, intensity);
  const { pipeline, workFiles, newId } = deps;
  const output = `${newId()}-preview.jpg`;
  let result;
  try {
    const { width, height, autoChoice } = await pipeline.previewFilter(
      workFiles.path(handle.baseName),
      workFiles.path(output),
      filter,
      intensity,
      removeShadows,
    );
    result = { bytes: await workFiles.read(output), width, height, autoChoice };
  } finally {
    await removeEach([output], (name) => workFiles.remove(name));
  }
  return { ...result, ms: performance.now() - start };
}

/** Remove the base if it still exists. */
export function closeFilterPreview(deps: { workFiles: WorkFiles }, handle: FilterPreview) {
  return deps.workFiles.remove(handle.baseName);
}
