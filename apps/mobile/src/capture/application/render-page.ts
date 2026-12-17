import type { ImagePipeline, PipelineRun, Quad, WorkFiles } from "@/imaging/application/ports";
import { newPageFileNames } from "@/library/application/page-file-names";
import type { DraftPage, DraftPageFiles, DraftStore, PageFiles } from "@/library/application/ports";
import { PDF_PAGE_SETTINGS } from "@/library/domain/page";
import type { Page } from "@/library/domain/page";
import { removeEach } from "@/shared/application/remove-each";

import { rotatedQuad } from "../domain/page-rotation";
import { filesNotIn, photoQuality } from "./batch";

export type RenderDeps = {
  pipeline: Pick<ImagePipeline, "process" | "resize" | "preparePreview">;
  /** The work folder, with a write for the plain copy of the original photo. */
  workFiles: WorkFiles & { write(name: string, bytes: Uint8Array): Promise<void> };
  pageFiles: Pick<PageFiles, "read" | "write" | "remove">;
  /** Gives a new unique id. */
  newId: () => string;
};

type PageRun = { width: number; height: number; photo: PipelineRun | null };

/** Use the same pixels for a new PDF page and for each later crop or turn. */
export async function renderPixels(
  pipeline: RenderDeps["pipeline"],
  input: string,
  corners: Quad | null,
  output: string,
  settings: Pick<Page, "isPdf" | "filter" | "filterIntensity" | "removeShadows">,
): Promise<PageRun> {
  if (settings.isPdf) {
    if (!corners) throw new Error("A PDF page must have four corners.");
    // preparePreview makes a JPEG without a filter or a quality check. The edge
    // limit cannot reduce a page of 16 million pixels or less.
    const { width, height } = await pipeline.preparePreview(input, corners, output, 16_000_000);
    return { width, height, photo: null };
  }
  const photo = await pipeline.process(
    input,
    corners,
    output,
    settings.filter,
    settings.filterIntensity,
    settings.removeShadows,
  );
  return { width: photo.width, height: photo.height, photo };
}

export type RenderPageDeps = RenderDeps & {
  drafts: Pick<DraftStore, "findDraft" | "replaceDraftPage">;
};

// The long edge of a thumbnail in the Library, in pixels (as in `import-photo.ts`).
const THUMBNAIL_EDGE = 400;

export type PageWithOriginal<P extends Page = Page> = P & { originalFile: string };

/** Gives the page of the open batch that has an original photo, or fails. */
export async function pageWithOriginal(
  drafts: Pick<DraftStore, "findDraft">,
  documentId: string,
  pageId: string,
): Promise<PageWithOriginal<DraftPage>> {
  const draft = await drafts.findDraft();
  const found = draft?.id === documentId ? draft.pages.find((page) => page.id === pageId) : null;
  if (!found) throw new Error(`The page ${pageId} is not in the open batch.`);
  return requireOriginal(found);
}

/** Check that the page still has its original photo. */
export function requireOriginal<P extends Page>(found: P): PageWithOriginal<P> {
  const { originalFile } = found;
  if (originalFile === null) {
    throw new Error(`The page ${found.id} has no original photo. The app cannot make it again.`);
  }
  return { ...found, originalFile };
}

export function renderBatchPage(
  deps: RenderPageDeps,
  documentId: string,
  { source, quality, ...page }: PageWithOriginal<DraftPage>,
  change: "crop" | "filter" | "rotate",
) {
  return renderPage(deps, page, (next, run) => {
    if (!run.photo) return deps.drafts.replaceDraftPage(documentId, next, source);
    // Only a new crop changes the area of the photo. Keep the decision for the same photo.
    const result =
      change === "crop" && quality !== "kept"
        ? photoQuality(run.photo)
        : quality
          ? { quality }
          : {};
    return deps.drafts.replaceDraftPage(documentId, { ...next, ...result }, source);
  });
}

/**
 * Makes the page and its thumbnail from the original photo with the new settings.
 * Write both files with new names before the row changes. If a step fails, remove
 * only the new files. Always remove the plain copies from the work folder.
 */
export async function renderPage(
  deps: RenderDeps,
  input: PageWithOriginal,
  write: (next: Page, run: PageRun) => Promise<DraftPageFiles>,
): Promise<void> {
  const page = input.isPdf ? { ...input, ...PDF_PAGE_SETTINGS } : input;
  const { pipeline, workFiles, pageFiles, newId } = deps;
  const job = newId();
  const originalWork = `${job}-original`;
  const pageWork = `${job}-page.jpg`;
  const thumbnailWork = `${job}-thumbnail.jpg`;
  const written: string[] = [];
  let replaced: { old: DraftPageFiles; page: Page };

  try {
    await workFiles.write(originalWork, await pageFiles.read(page.originalFile));
    const run = await renderPixels(
      pipeline,
      workFiles.path(originalWork),
      rotatedQuad(page.cropQuad, page.rotation),
      workFiles.path(pageWork),
      page,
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

    const rendered = { ...page, imageFile, width: run.width, height: run.height };
    replaced = { old: await write(rendered, run), page: rendered };
  } catch (error) {
    await removeEach(written, (name) => pageFiles.remove(name));
    throw error;
  } finally {
    await removeEach([originalWork, pageWork, thumbnailWork], (name) => workFiles.remove(name));
  }
  // After the commit: the old page file and thumbnail. The original photo stays in use.
  await removeEach(filesNotIn(replaced.old, replaced.page), (name) => pageFiles.remove(name));
}
