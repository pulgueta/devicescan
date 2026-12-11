import type { ImagePipeline, Quad, WorkFiles } from "@/imaging/application/ports";
import { formatScanTitle } from "@/library/application/format";
import type { UtcOffsetAt } from "@/library/application/format";
import { newPageFileNames } from "@/library/application/page-file-names";
import type { DocumentStore, PageFiles } from "@/library/application/ports";
import type { CaptureSource } from "@/library/domain/document-event";
import { NEW_PAGE_SETTINGS } from "@/library/domain/page";

import type { PhotoCamera, PhotoPicker } from "./ports";

export type ImportPhotoDeps = {
  pipeline: Pick<ImagePipeline, "process" | "resize">;
  workFiles: WorkFiles;
  pageFiles: PageFiles;
  documents: DocumentStore;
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
  | { outcome: "imported"; documentId: string }
  | { outcome: "cancelled" }
  /** `message` is the text of the error, for the development log. The person does not see it. */
  | { outcome: "failed"; reason: ImportFailure; message: string };

// The long edge of a thumbnail in the Library, in pixels.
const THUMBNAIL_EDGE = 400;

/** The four corners of the full photo, for a photo with no outline that the detector found. */
function fullFrame(width: number, height: number): Quad {
  return {
    topLeft: { x: 0, y: 0 },
    topRight: { x: width, y: 0 },
    bottomRight: { x: width, y: height },
    bottomLeft: { x: 0, y: height },
  };
}

/** Runs each clean-up step, also when a step fails. A clean-up failure must not hide the first error. */
async function removeEach(names: readonly string[], remove: (name: string) => Promise<void>) {
  for (const name of names) {
    // oxlint-disable-next-line no-await-in-loop -- One step at a time, in the order of the writes.
    await remove(name).catch(() => undefined);
  }
}

/**
 * Makes a document with one page from a photo in the work folder (from the camera or from an
 * import, as `source` tells): the page in the outline that the
 * detector found (or the full photo, with the record that no outline was found), a thumbnail,
 * three encrypted page files (the page, the original photo and the thumbnail), then the rows and
 * the first events in one database transaction. Gives the id of the new document.
 *
 * The files come first, then the database. When a step fails, the page files of this call are
 * removed and the error goes to the caller. The plain files of this call in the work folder (the
 * photo, the page and the thumbnail) are always removed.
 */
export async function importPhoto(
  deps: ImportPhotoDeps,
  photoName: string,
  source: CaptureSource,
): Promise<string> {
  const { pipeline, workFiles, pageFiles, documents, newId, now, utcOffsetAt } = deps;
  const capturedAt = now();
  const documentId = newId();
  const pageId = newId();
  const job = newId();
  const pageWork = `${job}-page.jpg`;
  const thumbnailWork = `${job}-thumbnail.jpg`;
  const written: string[] = [];

  try {
    // One call decodes the photo one time: it finds the outline and makes the page in it, or in the
    // full photo when it found no outline.
    const page = await pipeline.process(workFiles.path(photoName), null, workFiles.path(pageWork));
    const corners = page.detect?.corners ?? null;
    const cropQuad = corners ?? fullFrame(page.sourceWidth, page.sourceHeight);
    await pipeline.resize(workFiles.path(pageWork), workFiles.path(thumbnailWork), THUMBNAIL_EDGE);
    const processedAt = now();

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
    const encryptedAt = now();

    await documents.create(
      {
        id: documentId,
        title: formatScanTitle(capturedAt, utcOffsetAt),
        docType: "other",
        createdAt: capturedAt,
      },
      [
        {
          id: pageId,
          imageFile: names.imageFile,
          originalFile: names.originalFile,
          ...NEW_PAGE_SETTINGS,
          cropQuad,
          ...(corners === null ? { noOutlineFound: true as const } : {}),
          width: page.width,
          height: page.height,
        },
      ],
      [
        { kind: "captured", documentId, occurredAt: capturedAt, pageCount: 1, source },
        // No shadow removal (F29) and no text recognition (M2) exist yet. Thus the event has no
        // word count.
        { kind: "processed", documentId, occurredAt: processedAt, shadowsRemoved: false },
        { kind: "encrypted", documentId, occurredAt: encryptedAt },
      ],
    );
    return documentId;
  } catch (error) {
    await removeEach(written, (name) => pageFiles.remove(name));
    throw error;
  } finally {
    await removeEach([photoName, pageWork, thumbnailWork], (name) => workFiles.remove(name));
  }
}

/**
 * Gives the reason of an import failure from the error text of the pipeline (see
 * `packages/image-pipeline/cpp/core/codec.hpp` and `image.hpp`).
 */
export function importErrorReason(error: unknown): ImportFailure {
  const message = error instanceof Error ? error.message : "";
  // "The photo is too large to open." and "The image size W x H is too large."
  if (message.includes("is too large")) return "too-large";
  if (message.includes("Cannot decode the file")) return "unsupported";
  return "other";
}

/**
 * Lets the person pick one photo, then imports it (`importPhoto`). Calls `onPicked` after the pick,
 * before the import, so that the screen can show the progress.
 */
export async function importPickedPhoto(
  deps: ImportPhotoDeps & { picker: PhotoPicker },
  onPicked: () => void = () => undefined,
): Promise<ImportResult> {
  try {
    const photoName = await deps.picker.pickPhoto();
    if (photoName === null) return { outcome: "cancelled" };
    onPicked();
    return { outcome: "imported", documentId: await importPhoto(deps, photoName, "import") };
  } catch (error) {
    return failed(importErrorReason(error), error);
  }
}

/**
 * Takes one photo with the camera, then makes a document from it in the same steps as an import
 * (`importPhoto`). Calls `onTaken` after the photo, before the page is made, so that the screen can
 * show the progress.
 *
 * When a step fails, `removeCameraFiles` removes the temporary photo files of the camera before the
 * result: on Android the camera writes the photo file before the capture ends, and the capture can
 * fail after that, with no path for the app. The caller runs one capture at a time (`pageJobs`),
 * thus no capture writes a file during the clean-up.
 */
export async function importCameraPhoto(
  deps: ImportPhotoDeps & { camera: PhotoCamera; removeCameraFiles: () => Promise<void> },
  onTaken: () => void = () => undefined,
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
    return { outcome: "imported", documentId: await importPhoto(deps, photoName, "camera") };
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
