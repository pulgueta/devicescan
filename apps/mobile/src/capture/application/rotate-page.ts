import type { ImagePipeline, WorkFiles } from "@/imaging/application/ports";
import { newPageFileNames } from "@/library/application/page-file-names";
import type { DraftPageFiles, DraftStore, PageFiles } from "@/library/application/ports";
import type { Page } from "@/library/domain/page";

import { nextRotation, rotatedQuad } from "../domain/page-rotation";
import { filesNotIn, removeEach } from "./batch";

export type RotatePageDeps = {
  pipeline: Pick<ImagePipeline, "process" | "resize">;
  /** The work folder, with a write for the plain copy of the original photo. */
  workFiles: WorkFiles & { write(name: string, bytes: Uint8Array): Promise<void> };
  pageFiles: Pick<PageFiles, "read" | "write" | "remove">;
  drafts: Pick<DraftStore, "findDraft" | "replaceDraftPage">;
  /** Gives a new unique id. */
  newId: () => string;
};

// The long edge of a thumbnail in the Library, in pixels (as in `import-photo.ts`).
const THUMBNAIL_EDGE = 400;

/**
 * Turns a page of the open batch a quarter turn clockwise. The page is made again from its original
 * photo (no native rotation): the crop corners stay in their first order in the row, `rotation`
 * holds the turn, and the pipeline gets the corners shifted by the turn (`rotatedQuad`). Then a new
 * thumbnail, new page files with new names, and one transaction changes the row. The original photo
 * keeps its file. The old page file and thumbnail are removed only after the commit.
 *
 * When a step fails, the old page and its files stay, and the new page files of this call are
 * removed. The plain files of this call in the work folder are always removed. Fails when the page
 * is not in the open batch or has no original photo. No event is written.
 */
export async function rotateBatchPage(
  deps: RotatePageDeps,
  documentId: string,
  pageId: string,
): Promise<void> {
  const { pipeline, workFiles, pageFiles, drafts, newId } = deps;
  const draft = await drafts.findDraft();
  const found = draft?.id === documentId ? draft.pages.find((page) => page.id === pageId) : null;
  if (!found) throw new Error(`The page ${pageId} is not in the open batch.`);
  const { source, ...page } = found;
  if (page.originalFile === null) {
    throw new Error(`The page ${pageId} has no original photo. The app cannot make it again.`);
  }

  const rotation = nextRotation(page.rotation);
  const job = newId();
  const originalWork = `${job}-original`;
  const pageWork = `${job}-page.jpg`;
  const thumbnailWork = `${job}-thumbnail.jpg`;
  const written: string[] = [];
  let replaced: { old: DraftPageFiles; page: Page };

  try {
    await workFiles.write(originalWork, await pageFiles.read(page.originalFile));
    const run = await pipeline.process(
      workFiles.path(originalWork),
      rotatedQuad(page.cropQuad, rotation),
      workFiles.path(pageWork),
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

    const turned = { ...page, imageFile, rotation, width: run.width, height: run.height };
    replaced = { old: await drafts.replaceDraftPage(documentId, turned, source), page: turned };
  } catch (error) {
    await removeEach(written, (name) => pageFiles.remove(name));
    throw error;
  } finally {
    await removeEach([originalWork, pageWork, thumbnailWork], (name) => workFiles.remove(name));
  }
  // After the commit: the old page file and thumbnail. The original photo stays in use.
  await removeEach(filesNotIn(replaced.old, replaced.page), (name) => pageFiles.remove(name));
}
