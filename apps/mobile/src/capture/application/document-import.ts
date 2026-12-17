export type ImageSize = { width: number; height: number };

/** Each path is a local path in the work folder. Page numbers start at zero. */
export type DocumentImport = {
  pdfInfo(path: string): Promise<{ pageCount: number; isLocked: boolean }>;
  renderPdfPage(path: string, index: number, outPath: string): Promise<ImageSize>;
  convertToJpeg(path: string, outPath: string): Promise<ImageSize>;
};

export class ImportFileError extends Error {
  constructor(readonly code: "unsupported" | "too-large" | "locked") {
    super(code);
  }
}
