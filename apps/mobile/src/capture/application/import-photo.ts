import type { ImagePipeline, WorkFiles } from "@/imaging/application/ports";
import { formatScanTitle } from "@/library/application/format";
import type { UtcOffsetAt } from "@/library/application/format";
import { newPageFileNames } from "@/library/application/page-file-names";
import type { Draft, DraftPageData, DraftStore, PageFiles } from "@/library/application/ports";
import type { CaptureSource } from "@/library/domain/document-event";
import { NEW_PAGE_SETTINGS, PDF_PAGE_SETTINGS } from "@/library/domain/page";
import type { Page } from "@/library/domain/page";
import { removeEach } from "@/shared/application/remove-each";

import { fullQuad } from "../domain/crop-quad";
import { filesNotIn, openBatch, photoQuality } from "./batch";
import type { Batch } from "./batch";
import type { ImageSize } from "./document-import";
import type { PhotoCamera, PhotoPicker } from "./ports";
import { renderPixels } from "./render-page";

export type ImportPhotoDeps = {
  pipeline: Pick<ImagePipeline, "process" | "resize" | "preparePreview">;
  workFiles: WorkFiles;
  pageFiles: PageFiles;
  drafts: DraftStore;
  /** Gives a new unique id. */
  newId: () => string;
  now: () => Date;
  utcOffsetAt: UtcOffsetAt;
};

/**
 * Why an import failed, for the text that the person sees. `library`: the library did not open.
 * `camera`: the camera did not take the photo.
 */
export type ImportFailure = "unsupported" | "too-large" | "library" | "camera" | "other";

export type ImportResult =
  /** The page is in the open batch (new, or in the place of the retaken page). `batch` is the batch after it. */
  | { outcome: "added"; batch: Batch }
  | { outcome: "cancelled" }
  /** `message` is the text of the error, for the development log. The person does not see it. */
  | { outcome: "failed"; reason: ImportFailure; message: string };

type PhotoSettings = Pick<Page, "filter" | "filterIntensity" | "removeShadows">;

// The long edge of a thumbnail in the Library, in pixels.
const THUMBNAIL_EDGE = 400;

/**
 * Makes a page from a photo in the work folder: the page in the outline that the detector found (or
 * the full photo, with the record that no outline was found), a thumbnail, and three encrypted page
 * files with new names (the page, the original photo and the thumbnail). Then `store` writes the
 * page to the database.
 *
 * The files come first, then the database. When a step fails, the page files of this call are
 * removed and the error goes to the caller. The plain files of this call in the work folder (the
 * photo, the page and the thumbnail) are always removed.
 */
async function storeNewPage<Result>(
  deps: Pick<ImportPhotoDeps, "pipeline" | "workFiles" | "pageFiles" | "newId">,
  photoName: string,
  pageId: string,
  { filter, filterIntensity, removeShadows }: PhotoSettings,
  store: (page: DraftPageData) => Promise<Result>,
  pdfSize?: ImageSize,
): Promise<Result> {
  const { pipeline, workFiles, pageFiles, newId } = deps;
  const job = newId();
  const pageWork = `${job}-page.jpg`;
  const thumbnailWork = `${job}-thumbnail.jpg`;
  const written: string[] = [];

  try {
    const settings = pdfSize ? PDF_PAGE_SETTINGS : { filter, filterIntensity, removeShadows };
    const frame = pdfSize ? fullQuad(pdfSize) : null;
    const page = await renderPixels(
      pipeline,
      workFiles.path(photoName),
      frame,
      workFiles.path(pageWork),
      settings,
    );
    const corners = frame ?? page.photo?.detect?.corners;
    const cropQuad =
      corners ??
      fullQuad({
        width: page.photo?.sourceWidth ?? page.width,
        height: page.photo?.sourceHeight ?? page.height,
      });
    await pipeline.resize(workFiles.path(pageWork), workFiles.path(thumbnailWork), THUMBNAIL_EDGE);

    const names = newPageFileNames(newId);
    const files: [name: string, workName: string][] = [
      [names.imageFile, pageWork],
      [names.originalFile, photoName],
      [names.thumbnailFile, thumbnailWork],
    ];
    for (const [name, workName] of files) {
      // oxlint-disable-next-line no-await-in-loop -- One write at a time: a failure stops the next write, and one plain file is in memory at a time.
      await pageFiles.write(name, await workFiles.read(workName));
      written.push(name);
    }

    return await store({
      id: pageId,
      imageFile: names.imageFile,
      originalFile: names.originalFile,
      ...NEW_PAGE_SETTINGS,
      ...settings,
      cropQuad,
      ...(page.photo ? photoQuality(page.photo) : {}),
      ...(!corners ? { noOutlineFound: true as const } : {}),
      width: page.width,
      height: page.height,
    });
  } catch (error) {
    await removeEach(written, (name) => pageFiles.remove(name));
    throw error;
  } finally {
    await removeEach([photoName, pageWork, thumbnailWork], (name) => workFiles.remove(name));
  }
}

/** Gives the open batch after a change that committed. */
async function batchAfterChange(deps: Pick<ImportPhotoDeps, "drafts">): Promise<Batch> {
  // After the commit: a failure of this read does not remove the files of the stored page.
  const batch = await openBatch(deps);
  if (batch === null) throw new Error("The batch is not in the library.");
  return batch;
}

/** PDF pages do not set the filter for new photos. */
function newPhotoSettings(draft: Draft | null) {
  const { filter, filterIntensity } = draft?.pages.find((page) => !page.isPdf) ?? NEW_PAGE_SETTINGS;
  return { filter, filterIntensity, removeShadows: NEW_PAGE_SETTINGS.removeShadows };
}

/**
 * Adds one page to the open batch from a photo in the work folder (from the camera or from an
 * import, as `source` tells), in the steps of `storeNewPage`, then one database row. The first page
 * of a batch makes the draft document and its page row in one transaction; a next page goes after
 * the last page. No event is written: Save writes them (`saveBatch`). Gives the batch after the
 * page. When a step fails, the earlier pages of the batch stay.
 */
export async function addPageToBatch(
  deps: ImportPhotoDeps,
  photoName: string,
  source: CaptureSource,
  pdfSize?: ImageSize,
): Promise<Batch> {
  const { drafts, newId, now, utcOffsetAt } = deps;
  // The time of a new draft: the start of its first page.
  const capturedAt = now();

  // The batch queue keeps the draft in this state until the write.
  let draft: Draft | null;
  try {
    draft = await drafts.findDraft();
  } catch (error) {
    await removeEach([photoName], (name) => deps.workFiles.remove(name));
    throw error;
  }
  const settings = newPhotoSettings(draft);
  await storeNewPage(
    deps,
    photoName,
    newId(),
    settings,
    async (page) => {
      if (draft === null) {
        await drafts.createDraft(
          {
            id: newId(),
            title: formatScanTitle(capturedAt, utcOffsetAt),
            docType: "other",
            createdAt: capturedAt,
          },
          page,
          source,
        );
      } else {
        await drafts.addDraftPage(draft.id, page, source);
      }
    },
    pdfSize,
  );
  return batchAfterChange(deps);
}

/**
 * Replaces a page of the open batch with a new photo in the work folder (a retake), in the steps of
 * `storeNewPage`: new page files with new names, then one transaction changes the row. The page
 * keeps its id and place. A photo keeps its settings. A photo that replaces a PDF page uses the
 * batch settings. The crop is the new outline. The turn is 0.
 * Remove the old files only after the commit. If a step fails, the old page and its files stay.
 * No event is written. Gives the batch after the change.
 */
export async function retakeBatchPage(
  deps: ImportPhotoDeps,
  photoName: string,
  source: CaptureSource,
  pageId: string,
): Promise<Batch> {
  const { drafts, pageFiles } = deps;
  let target: {
    documentId: string;
    settings: PhotoSettings;
  };
  try {
    const draft = await drafts.findDraft();
    if (draft === null) throw new Error("No batch is open.");
    const page = draft.pages.find((item) => item.id === pageId);
    if (!page) throw new Error(`The page ${pageId} is not in the open batch.`);
    target = { documentId: draft.id, settings: page.isPdf ? newPhotoSettings(draft) : page };
  } catch (error) {
    // The photo is already in the work folder. The job did not start.
    await removeEach([photoName], (name) => deps.workFiles.remove(name));
    throw error;
  }

  const change = await storeNewPage(deps, photoName, pageId, target.settings, async (page) => ({
    old: await drafts.replaceDraftPage(target.documentId, page, source),
    page,
  }));
  // After the commit: only the old files that the new row does not use.
  await removeEach(filesNotIn(change.old, change.page), (name) => pageFiles.remove(name));
  return batchAfterChange(deps);
}

/** Adds the photo as a new page, or replaces the page `retakeOf` with it. */
export function addOrRetake(
  deps: ImportPhotoDeps,
  photoName: string,
  source: CaptureSource,
  retakeOf: string | undefined,
) {
  return retakeOf === undefined
    ? addPageToBatch(deps, photoName, source)
    : retakeBatchPage(deps, photoName, source, retakeOf);
}

/**
 * Gives the reason of an import failure from the error text of the pipeline (see
 * `packages/image-pipeline/cpp/core/codec.hpp` and `image.hpp`).
 */
export function importErrorReason(error: unknown): ImportFailure {
  const message = error instanceof Error ? error.message : "";
  // "The photo is too large to open." and "The image size W x H is too large."
  if (message.includes("is too large")) return "too-large";
  if (message.includes("Cannot decode the file") || message.includes("Cannot open the file"))
    return "unsupported";
  return "other";
}

/**
 * Lets the person pick one photo, then adds it to the open batch (`addPageToBatch`), or replaces
 * the page `retakeOf` with it (`retakeBatchPage`). Calls `onPicked` after the pick, before the page
 * is made, so that the screen can show the progress.
 */
export async function importPickedPhoto(
  deps: ImportPhotoDeps & { picker: PhotoPicker },
  onPicked: () => void = () => undefined,
  retakeOf?: string,
): Promise<ImportResult> {
  try {
    const photoName = await deps.picker.pickPhoto();
    if (photoName === null) return { outcome: "cancelled" };
    onPicked();
    return { outcome: "added", batch: await addOrRetake(deps, photoName, "import", retakeOf) };
  } catch (error) {
    return failed(importErrorReason(error), error);
  }
}

/**
 * Takes one photo with the camera, then adds it to the open batch in the same steps as an import
 * (`addPageToBatch`), or replaces the page `retakeOf` with it (`retakeBatchPage`). Calls `onTaken`
 * after the photo, before the page is made, so that the screen can show the progress.
 *
 * When a step fails, `removeCameraFiles` removes the temporary photo files of the camera before the
 * result: on Android the camera writes the photo file before the capture ends, and the capture can
 * fail after that, with no path for the app. The caller runs one capture at a time (`pageJobs`),
 * thus no capture writes a file during the clean-up.
 */
export async function importCameraPhoto(
  deps: ImportPhotoDeps & { camera: PhotoCamera; removeCameraFiles: () => Promise<void> },
  onTaken: () => void = () => undefined,
  retakeOf?: string,
): Promise<ImportResult> {
  let photoName: string;
  try {
    photoName = await deps.camera.takePhoto();
  } catch (error) {
    await removeCameraFiles(deps);
    return failed("camera", error);
  }
  onTaken();
  try {
    return { outcome: "added", batch: await addOrRetake(deps, photoName, "camera", retakeOf) };
  } catch (error) {
    await removeCameraFiles(deps);
    return failed(importErrorReason(error), error);
  }
}

/**
 * The clean-up after a failed capture. When it fails, the result stays the failure of the capture:
 * the clean-up at the next app start removes the files.
 */
async function removeCameraFiles(deps: { removeCameraFiles: () => Promise<void> }) {
  try {
    await deps.removeCameraFiles();
  } catch {
    // The clean-up at the next app start removes the files.
  }
}

function failed(reason: ImportFailure, error: unknown): ImportResult {
  return {
    outcome: "failed",
    reason,
    message: error instanceof Error ? error.message : String(error),
  };
}
