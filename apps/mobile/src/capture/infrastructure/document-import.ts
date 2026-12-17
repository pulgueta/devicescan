import { documentImportModule } from "../../../modules/document-import";
import { ImportFileError } from "../application/document-import";
import type { DocumentImport } from "../application/document-import";

async function read<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
    if (code === "unsupported" || code === "too-large" || code === "locked")
      throw new ImportFileError(code);
    throw error;
  }
}

export const documentImport: DocumentImport = {
  pdfInfo: (path) => read(() => documentImportModule().pdfInfo(path)),
  renderPdfPage: (path, index, out) =>
    read(() => documentImportModule().renderPdfPage(path, index, out)),
  convertToJpeg: (path, out) => read(() => documentImportModule().convertToJpeg(path, out)),
};
