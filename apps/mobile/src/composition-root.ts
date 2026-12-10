import { randomUUID } from "expo-crypto";

import { importPickedPhoto } from "@/capture/application/import-photo";
import type { ImportResult } from "@/capture/application/import-photo";
import { systemPhotoPicker } from "@/capture/infrastructure/photo-picker";
import { getScanDestinationLine } from "@/export/application/destination-line";
import { sampleRouteRepository } from "@/export/infrastructure/sample-routes";
import { removePipelineCheckFiles, runPipelineCheck } from "@/imaging/application/pipeline-check";
import { cacheFiles } from "@/imaging/infrastructure/cache-files";
import { nitroImagePipeline } from "@/imaging/infrastructure/nitro-image-pipeline";
import { imagePickerFolder, workFolder } from "@/imaging/infrastructure/work-folder";
import { getDocumentDetail } from "@/library/application/document-detail";
import { listLibraryRows } from "@/library/application/library-rows";
import type { LibraryFilter } from "@/library/application/library-rows";
import { openLibrary } from "@/library/application/open-library";
import { createThumbnailCache } from "@/library/application/thumbnails";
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
 * folder and the plain copies of the photo picker. It runs one time, before the first write of the
 * app.
 */
function cleanUpOnce() {
  cleanUp ??= (async () => {
    await pageFiles.removeTemporaryFiles();
    await workFolder.empty();
    await imagePickerFolder.empty();
  })();
  return cleanUp;
}

let library:
  | Promise<{
      documents: ReturnType<typeof sqliteDocumentRepository>;
      events: ReturnType<typeof sqliteDocumentEventLog>;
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
      return { documents: sqliteDocumentRepository(db), events: sqliteDocumentEventLog(db) };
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
  const { documents } = await libraryOnce();
  return listLibraryRows({ documents, routes: sampleRouteRepository, utcOffsetAt }, filter);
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

/**
 * Lets the person pick one photo from the photo library, and makes a new document from it.
 * `onPicked` runs after the pick, before the import.
 */
export async function importPhotoFromLibrary(onPicked?: () => void): Promise<ImportResult> {
  let documents;
  try {
    ({ documents } = await libraryOnce());
  } catch (error) {
    return {
      outcome: "failed",
      reason: "library",
      message: error instanceof Error ? error.message : String(error),
    };
  }
  return importPickedPhoto(
    {
      pipeline: nitroImagePipeline,
      workFiles: workFolder,
      pageFiles,
      documents,
      picker: systemPhotoPicker({
        moveIn: (uri, name) => workFolder.moveIn(uri, name),
        newId: randomUUID,
      }),
      newId: randomUUID,
      now,
      utcOffsetAt,
    },
    onPicked,
  );
}

export function getScanDestination() {
  return getScanDestinationLine(sampleRouteRepository);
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
