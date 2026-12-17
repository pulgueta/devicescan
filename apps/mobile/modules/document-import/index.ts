import { requireNativeModule } from "expo";

type Size = { width: number; height: number };

type DocumentImportModule = {
  pdfInfo(path: string): Promise<{ pageCount: number; isLocked: boolean }>;
  renderPdfPage(path: string, index: number, outPath: string): Promise<Size>;
  convertToJpeg(path: string, outPath: string): Promise<Size>;
};

export function documentImportModule() {
  return requireNativeModule<DocumentImportModule>("DocumentImport");
}
