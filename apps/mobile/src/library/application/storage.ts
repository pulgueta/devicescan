import { removeEach } from "@/shared/application/remove-each";

import { storedFiles } from "./page-file-names";
import type { DocumentStore, PageFiles, PageFileSizes } from "./ports";

type Originals = {
  documents: Pick<DocumentStore, "savedOriginals">;
  pageFiles: PageFileSizes;
};

async function originalSizes({ documents, pageFiles }: Originals) {
  const sizes = new Map<string, number>();
  for (const name of await documents.savedOriginals()) {
    // oxlint-disable-next-line no-await-in-loop -- Read one file at a time for a large library.
    sizes.set(name, await pageFiles.size(name));
  }
  return sizes;
}

export async function originalsSpace(deps: Originals) {
  let bytes = 0;
  for (const size of (await originalSizes(deps)).values()) bytes += size;
  return bytes;
}

export async function deleteOriginals(
  deps: Originals & {
    documents: Pick<DocumentStore, "clearSavedOriginals">;
    pageFiles: Pick<PageFiles, "remove">;
  },
) {
  const sizes = await originalSizes(deps);
  await deps.documents.clearSavedOriginals();
  let bytes = 0;
  await removeEach(sizes.keys(), async (name) => {
    await deps.pageFiles.remove(name);
    bytes += sizes.get(name) ?? 0;
  });
  return { bytes };
}

export async function deleteDocument(
  deps: { documents: Pick<DocumentStore, "deleteDocument">; pageFiles: Pick<PageFiles, "remove"> },
  documentId: string,
) {
  const pages = await deps.documents.deleteDocument(documentId);
  await removeEach(pages.flatMap(storedFiles), (name) => deps.pageFiles.remove(name));
}
