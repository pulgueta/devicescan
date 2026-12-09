import { getScanDestinationLine } from "@/export/application/destination-line";
import { sampleRouteRepository } from "@/export/infrastructure/sample-routes";
import { removePipelineCheckFiles, runPipelineCheck } from "@/imaging/application/pipeline-check";
import { cacheFiles } from "@/imaging/infrastructure/cache-files";
import { nitroImagePipeline } from "@/imaging/infrastructure/nitro-image-pipeline";
import { getDocumentDetail } from "@/library/application/document-detail";
import { listLibraryRows } from "@/library/application/library-rows";
import type { LibraryFilter } from "@/library/application/library-rows";
import {
  sampleDocumentEventLog,
  sampleDocumentRepository,
} from "@/library/infrastructure/sample-library";
import { getDatabaseKey } from "@/security/application/database-key";
import { runStorageCheck } from "@/security/application/storage-check";
import { randomBytes } from "@/security/infrastructure/random-bytes";
import { secureKeyStore } from "@/security/infrastructure/secure-key-store";
import { storageCheckDatabase } from "@/security/infrastructure/storage-check-database";

// The one place that connects the adapters to the use cases. The UI imports only from this file
// and from the application layer.
const deps = {
  documents: sampleDocumentRepository,
  events: sampleDocumentEventLog,
  routes: sampleRouteRepository,
  utcOffsetAt: (instant: Date) => -instant.getTimezoneOffset(),
  now: () => new Date(),
};

export function listRows(filter: LibraryFilter) {
  return listLibraryRows(deps, filter);
}

export function getDocument(id: string) {
  return getDocumentDetail(deps, id);
}

export function getScanDestination() {
  return getScanDestinationLine(deps.routes);
}

export async function checkStorage() {
  const key = await getDatabaseKey({ keyStore: secureKeyStore, randomBytes });
  return runStorageCheck({ ...storageCheckDatabase, now: () => performance.now() }, key);
}

export function checkPipeline() {
  return runPipelineCheck({ pipeline: nitroImagePipeline, files: cacheFiles });
}

export function removePipelineCheckOutput() {
  return removePipelineCheckFiles(cacheFiles);
}
