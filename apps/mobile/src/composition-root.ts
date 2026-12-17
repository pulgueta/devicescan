import { randomUUID } from "expo-crypto";

import { readAutoCapture, writeAutoCapture } from "@/capture/application/auto-capture-setting";
import {
  deleteBatchPage,
  discardBatch,
  keepBatchPage,
  moveBatchPage,
  openBatch,
  saveBatch,
} from "@/capture/application/batch";
import type { BatchPage } from "@/capture/application/batch";
import { batchQueue } from "@/capture/application/batch-queue";
import { readCaptureMode, writeCaptureMode } from "@/capture/application/capture-mode-setting";
import type { CaptureMode } from "@/capture/application/capture-mode-setting";
import { cropBatchPage, openCrop } from "@/capture/application/crop-page";
import type { CropCorners, Size } from "@/capture/application/crop-page";
import {
  cropDocumentPage as applyDocumentCrop,
  filterDocument as applyDocumentFilter,
  openDocumentCrop as startDocumentCrop,
  openDocumentFilterPreview as openDocumentPreview,
} from "@/capture/application/document-page";
import {
  filterBatch as applyBatchFilter,
  filterBatchPage,
} from "@/capture/application/filter-page";
import type { PageShadow } from "@/capture/application/filter-page";
import {
  closeFilterPreview as closePreview,
  openFilterPreview as openPreview,
  renderFilterPreview as renderPreview,
} from "@/capture/application/filter-preview";
import type { FilterPreview } from "@/capture/application/filter-preview";
import { importImages } from "@/capture/application/import-images";
import type {
  ImageImportResult,
  ImportControl,
  ImportSource,
} from "@/capture/application/import-images";
import { importCameraPhoto } from "@/capture/application/import-photo";
import type { ImportPhotoDeps, ImportResult } from "@/capture/application/import-photo";
import { readLens, writeLens } from "@/capture/application/lenses";
import type { OutlineCheckResult } from "@/capture/application/outline-rate";
import type { PhotoCamera } from "@/capture/application/ports";
import { rotateBatchPage } from "@/capture/application/rotate-page";
import type { Light } from "@/capture/application/scan-camera";
import { cameraTemporaryFiles } from "@/capture/infrastructure/camera-temporary-files";
import { useDocumentCamera, useLiveOutline } from "@/capture/infrastructure/document-camera";
import { documentImport } from "@/capture/infrastructure/document-import";
import { clearFilePicker, systemFilePicker } from "@/capture/infrastructure/file-picker";
import { nitroFrameOutlineDetector } from "@/capture/infrastructure/nitro-frame-detector";
import { systemPhotoPicker } from "@/capture/infrastructure/photo-picker";
import {
  readExportChoices as readChoices,
  writeExportChoices as writeChoices,
} from "@/export/application/choices-setting";
import { getScanDestinationLine } from "@/export/application/destination-line";
import { exportDocument as runExport } from "@/export/application/document-files";
import { recordSave as logSave, recordShare as logShare } from "@/export/application/record-export";
import {
  saveDocument as saveFiles,
  shareDocument as shareFile,
} from "@/export/application/share-save";
import type { ExportChoices } from "@/export/domain/options";
import { exportFolder } from "@/export/infrastructure/export-folder";
import { folderFiles, folderPicker, shareSheet } from "@/export/infrastructure/share-save";
import { sqliteRouteRepository } from "@/export/infrastructure/sqlite-routes";
import { removePipelineCheckFiles, runPipelineCheck } from "@/imaging/application/pipeline-check";
import { cacheFiles } from "@/imaging/infrastructure/cache-files";
import { nitroImagePipeline } from "@/imaging/infrastructure/nitro-image-pipeline";
import { imagePickerFolder, workFolder } from "@/imaging/infrastructure/work-folder";
import { getDocumentDetail } from "@/library/application/document-detail";
import { listLibraryRows } from "@/library/application/library-rows";
import type { LibraryFilter } from "@/library/application/library-rows";
import { openLibrary } from "@/library/application/open-library";
import {
  deleteDocument as removeDocument,
  deleteOriginals as removeOriginals,
  originalsSpace as measureOriginals,
} from "@/library/application/storage";
import { createThumbnailCache } from "@/library/application/thumbnails";
import type { PageFilter } from "@/library/domain/page";
import { jpegDataUri } from "@/library/infrastructure/jpeg-data-uri";
import { createPageFiles } from "@/library/infrastructure/page-files";
import { documentFolder, documentFolderUri } from "@/library/infrastructure/page-files-folder";
import {
  sqliteDocumentEventLog,
  sqliteDocumentRepository,
} from "@/library/infrastructure/sqlite-library";
import { getDatabaseKey } from "@/security/application/database-key";
import { createPageCipher } from "@/security/application/page-cipher";
import { runStorageCheck } from "@/security/application/storage-check";
import { quickCryptoPrimitives } from "@/security/infrastructure/quick-crypto-primitives";
import { randomBytes } from "@/security/infrastructure/random-bytes";
import { secureKeyStore } from "@/security/infrastructure/secure-key-store";
import { storageCheckDatabase } from "@/security/infrastructure/storage-check-database";
import { systemBackupExclusion } from "@/shared/infrastructure/backup-exclusion";
import { databaseFolder, openEncryptedDatabase } from "@/shared/infrastructure/encrypted-database";
import { migrate } from "@/shared/infrastructure/migrations";
import { sqliteSettingStore } from "@/shared/infrastructure/sqlite-settings";

// The one place that connects the adapters to the use cases. The UI imports only from this file
// and from the application layer.
const databaseKey = () => getDatabaseKey({ keyStore: secureKeyStore, randomBytes });

// The page files are in the folder "pages" in the document folder of the app.
const PAGE_FOLDER = "pages";
const pageFolder = documentFolder(PAGE_FOLDER);
const pageFilesWithKey = (dataKey: () => Promise<string>) =>
  createPageFiles({
    cipher: createPageCipher({ primitives: quickCryptoPrimitives, randomBytes, dataKey }),
    folder: pageFolder,
    randomBytes,
  });
const pageFiles = pageFilesWithKey(databaseKey);

const LIBRARY_DATABASE = "library.db";
// A thumbnail data URI has approximately 50 KB. 60 of them use approximately 3 MB of memory.
const THUMBNAIL_CACHE_SIZE = 60;
// A page image data URI can have some megabytes. Thus the cache keeps only a few.
const PAGE_IMAGE_CACHE_SIZE = 3;

const thumbnails = createThumbnailCache({
  pageFiles,
  toDataUri: jpegDataUri,
  capacity: THUMBNAIL_CACHE_SIZE,
});
const pageImages = createThumbnailCache({
  pageFiles,
  toDataUri: jpegDataUri,
  capacity: PAGE_IMAGE_CACHE_SIZE,
});

// The folders of the library. They must not go into a system backup.
const libraryFolders = () => [databaseFolder(), documentFolderUri(PAGE_FOLDER)];
const utcOffsetAt = (instant: Date) => -instant.getTimezoneOffset();
const now = () => new Date();

let cleanUp: Promise<void> | undefined;

/**
 * Removes the files that a crash can leave: the temporary page files, the plain files in the work
 * and export folders, the copies of the pickers and the temporary photos of the camera.
 * It runs one time, before the first write of the app.
 */
function cleanUpOnce() {
  cleanUp ??= (async () => {
    await pageFiles.removeTemporaryFiles();
    await workFolder.empty();
    await exportFolder.clear();
    await imagePickerFolder.empty();
    await clearFilePicker();
    await cameraTemporaryFiles.empty(process.env.EXPO_OS);
  })();
  return cleanUp;
}

let library:
  | Promise<{
      documents: ReturnType<typeof sqliteDocumentRepository>;
      events: ReturnType<typeof sqliteDocumentEventLog>;
      routes: ReturnType<typeof sqliteRouteRepository>;
      settings: ReturnType<typeof sqliteSettingStore>;
    }>
  | undefined;

/**
 * Cleans up, excludes the library folders from the system backup, then opens the encrypted library
 * database and migrates it, one time.
 */
function libraryOnce() {
  library ??= openLibrary({
    cleanUp: cleanUpOnce,
    folders: libraryFolders(),
    backup: systemBackupExclusion,
    open: async () => {
      const db = await openEncryptedDatabase(LIBRARY_DATABASE, await databaseKey());
      await migrate(db);
      return {
        documents: sqliteDocumentRepository(db),
        events: sqliteDocumentEventLog(db),
        routes: sqliteRouteRepository(db),
        settings: sqliteSettingStore(db),
      };
    },
  });
  return library;
}

/**
 * Starts the app: the clean-up, the backup exclusion, then the library database. Each later call
 * gives the same result. A failure stays until the app starts again.
 */
export async function startApp() {
  await libraryOnce();
}

export async function listRows(filter: LibraryFilter) {
  const { documents, routes } = await libraryOnce();
  return listLibraryRows({ documents, routes, utcOffsetAt }, filter);
}

export async function getDocument(id: string) {
  const { documents, events } = await libraryOnce();
  return getDocumentDetail({ documents, events, utcOffsetAt, now }, id);
}

/** Gives a thumbnail as a data URI. The thumbnail is decrypted in memory, not on the disk. */
export function getThumbnail(name: string) {
  return thumbnails.get(name);
}

/** Gives a page image as a data URI. The image is decrypted in memory, not on the disk. */
export function getPageImage(name: string) {
  return pageImages.get(name);
}

// Run the changes to the open batch one at a time. Each job reads the draft before it writes.
// Save and Discard wait for an earlier job and thus include its page.
// The same queue orders edits of saved documents.
const inBatchOrder = batchQueue();

/** Gives the size in bytes of the encrypted originals of saved pages. */
export function originalsSpace() {
  return inBatchOrder(async () => {
    const { documents } = await libraryOnce();
    return measureOriginals({ documents, pageFiles });
  });
}

/** Keep edits and Save out of the interval between the size read and the file removal. */
export function deleteOriginals() {
  return inBatchOrder(async () => {
    const { documents } = await libraryOnce();
    return removeOriginals({ documents, pageFiles });
  });
}

function removeDocumentFile(name: string) {
  thumbnails.remove(name);
  pageImages.remove(name);
  return pageFiles.remove(name);
}

export function deleteDocument(id: string) {
  return inBatchOrder(async () => {
    const { documents } = await libraryOnce();
    await removeDocument({ documents, pageFiles: { remove: removeDocumentFile } }, id);
  });
}

/**
 * Gives the open batch of the scan screen (a draft document), or `null` when none is open. The read
 * waits for the changes of the batch that started before it: for example a screen that gets the
 * focus after the review sees the delete that the review committed when it closed.
 */
export function getBatch() {
  return inBatchOrder(async () => {
    const { documents } = await libraryOnce();
    return openBatch({ drafts: documents });
  });
}

/** Remove the quality warning for this photo. */
export function keepPage(documentId: string, page: BatchPage) {
  return inBatchOrder(async () => {
    const { documents } = await libraryOnce();
    await keepBatchPage(documents, documentId, page);
  });
}

/** Saves the open batch as a document with its first events. */
export function saveCurrentBatch(documentId: string) {
  return inBatchOrder(async () => {
    const { documents } = await libraryOnce();
    await saveBatch({ drafts: documents, now }, documentId);
  });
}

/** Removes the open batch: its rows, then its encrypted page files. */
export function discardCurrentBatch(documentId: string) {
  return inBatchOrder(async () => {
    const { documents } = await libraryOnce();
    await discardBatch({ drafts: documents, pageFiles }, documentId);
  });
}

/** Each edit gets the store after the earlier jobs in the queue. */
async function pageEditDeps() {
  const { documents } = await libraryOnce();
  return {
    pipeline: nitroImagePipeline,
    workFiles: workFolder,
    pageFiles,
    drafts: documents,
    documents,
    newId: randomUUID,
  };
}

/** Turns a page of the open batch a quarter turn clockwise. */
export function rotatePage(documentId: string, pageId: string) {
  return inBatchOrder(async () => rotateBatchPage(await pageEditDeps(), documentId, pageId));
}

/** Gives the display copy of the original photo, the crop aids and the stored crop. */
export function openPageCrop(documentId: string, pageId: string) {
  return inBatchOrder(async () =>
    openCrop({ ...(await pageEditDeps()), toDataUri: jpegDataUri }, documentId, pageId),
  );
}

/** Sets the crop in pixels of the source photo. */
export function cropPage(documentId: string, pageId: string, quad: CropCorners, source: Size) {
  return inBatchOrder(async () =>
    cropBatchPage(await pageEditDeps(), documentId, pageId, quad, source),
  );
}

/** Sets the filter and its intensity for one page of the open batch. */
export function filterPage(
  documentId: string,
  pageId: string,
  filter: PageFilter,
  intensity: number,
) {
  return inBatchOrder(async () =>
    filterBatchPage(await pageEditDeps(), documentId, pageId, filter, intensity),
  );
}

export function filterBatch(
  documentId: string,
  filter: PageFilter,
  intensity: number,
  shadow: PageShadow,
) {
  return inBatchOrder(async () =>
    applyBatchFilter(await pageEditDeps(), documentId, filter, intensity, shadow),
  );
}

export { jpegDataUri };

export function openFilterPreview(documentId: string, pageId: string) {
  return inBatchOrder(async () => openPreview(await pageEditDeps(), documentId, pageId));
}

export function openDocumentCrop(documentId: string, pageId: string) {
  return inBatchOrder(async () =>
    startDocumentCrop({ ...(await pageEditDeps()), toDataUri: jpegDataUri }, documentId, pageId),
  );
}

export function cropDocumentPage(
  documentId: string,
  pageId: string,
  quad: CropCorners,
  source: Size,
) {
  return inBatchOrder(async () =>
    applyDocumentCrop(await pageEditDeps(), documentId, pageId, quad, source),
  );
}

export function openDocumentFilterPreview(documentId: string, pageId: string) {
  return inBatchOrder(async () => openDocumentPreview(await pageEditDeps(), documentId, pageId));
}

export function filterDocument(
  documentId: string,
  filter: PageFilter,
  intensity: number,
  shadow: PageShadow,
) {
  return inBatchOrder(async () =>
    applyDocumentFilter(await pageEditDeps(), documentId, filter, intensity, shadow),
  );
}

/** Keep the saved pages in the same order and state for all size steps. */
export function exportDocument(documentId: string, choices: ExportChoices) {
  return inBatchOrder(async () =>
    runExport({ ...(await pageEditDeps()), exportFolder }, documentId, choices),
  );
}

// Only the export needs the edit queue. Do not block edits while a system sheet is open.
// Keep the one export folder for this job until it is empty, even after an Android swipe.
const inExportOrder = batchQueue();

type ExportScreen = {
  isOpen: () => boolean;
  onExportEnd?(duration: number, madeFiles: boolean): void;
};

function exportJob(screen: ExportScreen) {
  return {
    exportFolder,
    isOpen: screen.isOpen,
    exportDocument: async (id: string, choices: ExportChoices) => {
      const start = performance.now();
      let madeFiles = false;
      try {
        const result = await exportDocument(id, choices);
        madeFiles = result.kind === "done";
        return result;
      } finally {
        screen.onExportEnd?.(performance.now() - start, madeFiles);
      }
    },
  };
}

export function shareDocument(id: string, choices: ExportChoices, screen: ExportScreen) {
  return inExportOrder(() =>
    shareFile({ ...exportJob(screen), shareSheet, recordShare }, id, choices),
  );
}

export function saveDocument(id: string, choices: ExportChoices, screen: ExportScreen) {
  return inExportOrder(async () => {
    const { settings } = await libraryOnce();
    return saveFiles(
      { ...exportJob(screen), settings, folderPicker, folderFiles: folderFiles(), recordSave },
      id,
      choices,
    );
  });
}

export async function recordShare(documentId: string) {
  const { events } = await libraryOnce();
  await logShare({ events, now }, documentId);
}

export async function recordSave(documentId: string) {
  const { events } = await libraryOnce();
  await logSave({ events, now }, documentId);
}

export function readExportChoices() {
  return readChoices({ read: async (key) => (await libraryOnce()).settings.read(key) });
}

export async function writeExportChoices(choices: ExportChoices) {
  const { settings } = await libraryOnce();
  await writeChoices(settings, choices);
}

// Render and close use only work files. The slider must not wait for a full batch render.
export function renderFilterPreview(
  handle: FilterPreview,
  filter: PageFilter,
  intensity: number,
  removeShadows: boolean,
) {
  return renderPreview(
    { pipeline: nitroImagePipeline, workFiles: workFolder, newId: randomUUID },
    handle,
    filter,
    intensity,
    removeShadows,
  );
}

export function closeFilterPreview(handle: FilterPreview) {
  return closePreview({ workFiles: workFolder }, handle);
}

/** Deletes a page of the open batch: its row, then its encrypted page files. */
export function deletePage(documentId: string, pageId: string) {
  return inBatchOrder(async () => {
    const { documents } = await libraryOnce();
    await deleteBatchPage({ drafts: documents, pageFiles }, documentId, pageId);
  });
}

/** Moves a page of the open batch `offset` places: -1 to the left, 1 to the right. */
export function movePage(documentId: string, pageId: string, offset: number) {
  return inBatchOrder(async () => {
    const { documents } = await libraryOnce();
    await moveBatchPage({ drafts: documents }, documentId, pageId, offset);
  });
}

/** Keep Save and Discard out of the queue until the last page or a stop. */
export function importSelectedImages(
  source: ImportSource,
  control: ImportControl,
  retakeOf?: string,
): Promise<ImageImportResult> {
  return inBatchOrder(async () => {
    const deps = await importDeps();
    if ("outcome" in deps) return deps;
    const picker =
      source === "photos"
        ? systemPhotoPicker({
            moveIn: (uri, name) => workFolder.moveIn(uri, name),
            clear: imagePickerFolder.empty,
            newId: randomUUID,
          })
        : systemFilePicker({
            copyIn: (uri, name) => workFolder.copyIn(uri, name),
            newId: randomUUID,
          });
    return importImages(
      picker,
      { ...deps, header: (name) => workFolder.header(name), documents: documentImport },
      control,
      retakeOf,
    );
  });
}

/**
 * Takes one photo with the camera of the scan screen (`useScanCamera`), and adds it to the open
 * batch, or replaces the page `retakeOf` with it. `onTaken` runs after the photo, before the page
 * is made. When the capture or the import fails, the temporary photo files of the camera are
 * removed.
 */
export function takePhotoWithCamera(
  camera: PhotoCamera,
  onTaken?: () => void,
  retakeOf?: string,
): Promise<ImportResult> {
  return inBatchOrder(async () => {
    const deps = await importDeps();
    if ("outcome" in deps) return deps;
    return importCameraPhoto(
      {
        ...deps,
        camera,
        removeCameraFiles: () => cameraTemporaryFiles.empty(process.env.EXPO_OS),
      },
      onTaken,
      retakeOf,
    );
  });
}

/** The ports of an import, or the `library` failure when the library did not open. */
async function importDeps(): Promise<
  ImportPhotoDeps | Extract<ImportResult, { outcome: "failed" }>
> {
  try {
    const { documents } = await libraryOnce();
    return {
      pipeline: nitroImagePipeline,
      workFiles: workFolder,
      pageFiles,
      drafts: documents,
      newId: randomUUID,
      now,
      utcOffsetAt,
    };
  } catch (error) {
    return {
      outcome: "failed",
      reason: "library",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export function getLensSetting() {
  return readLens({ read: async (key) => (await libraryOnce()).settings.read(key) });
}

export async function setLensSetting(id: string) {
  await writeLens((await libraryOnce()).settings, id);
}

const moveCameraPhoto = (path: string, name: string) => workFolder.moveInPath(path, name);

/**
 * The selected back camera of the scan screen and its photo output. `camera` is the port for
 * `takePhotoWithCamera`. Call it only after the person gave the camera permission.
 */
export function useScanCamera() {
  return useDocumentCamera({
    readLens: getLensSetting,
    moveIn: moveCameraPhoto,
    newId: randomUUID,
  });
}

/**
 * The live page outline of the scan screen (F01). It detects only while `isEnabled` is true. Give
 * `frameOutput` to `DocumentCameraView` and `outline` to the outline view. `onResult` is only for the
 * development check.
 */
export function useScanOutline(options: {
  isEnabled: boolean;
  onResult?: (result: OutlineCheckResult) => void;
  onAutoLight?: ((next: Light) => void) | undefined;
}) {
  return useLiveOutline({ detect: nitroFrameOutlineDetector(), ...options });
}

export { systemCaptureButtons as captureButtons } from "@/capture/infrastructure/capture-buttons";
export { DocumentCameraView, useCameraAccess } from "@/capture/infrastructure/document-camera";

/**
 * The kept auto-capture switch of the scan screen. It is on for a new installation, and also when
 * the library did not open (the capture then shows its own failure).
 */
export async function getAutoCaptureSetting(): Promise<boolean> {
  return readAutoCapture({ read: async (key) => (await libraryOnce()).settings.read(key) });
}

/** Keeps the auto-capture switch for the next sessions. */
export async function setAutoCaptureSetting(isOn: boolean): Promise<void> {
  const { settings } = await libraryOnce();
  await writeAutoCapture(settings, isOn);
}

/**
 * The kept capture mode of the scan screen. It is batch mode for a new installation, and also when
 * the library did not open.
 */
export async function getCaptureModeSetting(): Promise<CaptureMode> {
  return readCaptureMode({ read: async (key) => (await libraryOnce()).settings.read(key) });
}

/** Keeps the capture mode for the next sessions. */
export async function setCaptureModeSetting(mode: CaptureMode): Promise<void> {
  const { settings } = await libraryOnce();
  await writeCaptureMode(settings, mode);
}

export function getScanDestination() {
  return getScanDestinationLine({
    findDefault: async () => (await libraryOnce()).routes.findDefault(),
  });
}

export async function checkStorage() {
  // The check writes page files. The clean-up must not remove its temporary files.
  await cleanUpOnce();
  const key = await databaseKey();
  return runStorageCheck(
    {
      ...storageCheckDatabase,
      pageFiles: (checkKey) => pageFilesWithKey(async () => checkKey),
      pageFileOnDisk: (name) => pageFolder.read(name),
      primitives: quickCryptoPrimitives,
      libraryFolders: libraryFolders(),
      backup: systemBackupExclusion,
      now: () => performance.now(),
    },
    key,
  );
}

export function checkPipeline() {
  return runPipelineCheck({ pipeline: nitroImagePipeline, files: cacheFiles });
}

export function removePipelineCheckOutput() {
  return removePipelineCheckFiles(cacheFiles);
}
