import type { ImagePipeline, PdfPage, WorkFiles } from "@/imaging/application/ports";
import type { PageFiles } from "@/library/application/ports";
import type { Page } from "@/library/domain/page";

import {
  exportFileName,
  isExportChoices,
  JPEG_QUALITY,
  paperSize,
  pixelLimits,
  TARGET_STEPS,
  targetBytesFor,
} from "../domain/options";
import type { ExportChoices, ExportStep } from "../domain/options";
import type { ExportFolder } from "./ports";

export type {
  ExportChoices,
  ExportFormat,
  ExportSize,
  ExportStep,
  PageSize,
  Quality,
} from "../domain/options";

type SavedPage = Pick<Page, "imageFile" | "width" | "height">;

export type ExportDeps = {
  documents: {
    findById(id: string): Promise<{ title: string } | null>;
    pagesOf(id: string): Promise<SavedPage[]>;
  };
  pageFiles: Pick<PageFiles, "read">;
  workFiles: Pick<WorkFiles, "path" | "remove"> & {
    write(name: string, bytes: Uint8Array): Promise<void>;
  };
  exportFolder: ExportFolder;
  pipeline: Pick<ImagePipeline, "exportPage" | "writePdf">;
  newId: () => string;
};

export type ExportFile = { name: string; path: string; bytes: number };
export type ExportResult =
  | { kind: "done"; files: ExportFile[]; totalBytes: number; step: ExportStep }
  | { kind: "too-large"; targetBytes: number; smallestBytes: number };

export async function exportDocument(
  deps: ExportDeps,
  documentId: string,
  choices: ExportChoices,
): Promise<ExportResult> {
  if (!isExportChoices(choices)) throw new Error("The export choices are not valid.");
  const { documents, exportFolder } = deps;
  await exportFolder.clear();
  const document = await documents.findById(documentId);
  if (!document) throw new Error("The document is not saved.");
  const pages = await documents.pagesOf(documentId);
  if (pages.length === 0) throw new Error("The document has no saved pages.");

  const { size } = choices;
  const steps = size.kind === "quality" ? [size.quality] : TARGET_STEPS;
  const targetBytes = size.kind === "target" ? targetBytesFor(size.megabytes) : Infinity;
  let totalBytes = 0;
  try {
    for (const step of steps) {
      // oxlint-disable-next-line no-await-in-loop -- Stop at the first size that fits.
      const files = await runStep(deps, document.title, pages, choices, step);
      totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
      if (totalBytes <= targetBytes) return { kind: "done", files, totalBytes, step };
      // oxlint-disable-next-line no-await-in-loop -- No file from this step can stay.
      await exportFolder.clear();
    }
  } catch (error) {
    await exportFolder.clear().catch(() => undefined);
    throw error;
  }
  return { kind: "too-large", targetBytes, smallestBytes: totalBytes };
}

async function runStep(
  { workFiles, exportFolder, pageFiles, pipeline, newId }: ExportDeps,
  title: string,
  pages: SavedPage[],
  { format, pageSize }: ExportChoices,
  step: ExportStep,
) {
  const job = newId();
  const pdfPages: PdfPage[] = [];
  const pdfInputs: string[] = [];
  const files: ExportFile[] = [];

  async function writePage(page: SavedPage, pageNumber: number) {
    const base = job + "-" + pageNumber;
    const input = base + ".jpg";
    const source = workFiles.path(input);
    const paper = paperSize(page, pageSize);
    const { width, height } = pixelLimits(page, paper, step);
    const quality = JPEG_QUALITY[step];

    // Only a High PDF needs the plain input until the PDF writer finishes.
    const keepInput = format === "pdf" && step === "high";
    if (keepInput) pdfInputs.push(input);
    try {
      const plain = await pageFiles.read(page.imageFile);
      await workFiles.write(input, plain);
      if (format === "pdf") {
        let jpegPath = source;
        if (!keepInput) {
          const name = base + "-pdf.jpg";
          pdfInputs.push(name);
          jpegPath = workFiles.path(name);
          await pipeline.exportPage(source, jpegPath, width, height, "jpeg", quality);
        }
        pdfPages.push({ jpegPath, ...paper });
        return;
      }

      const name = exportFileName(title, format, pageNumber);
      const path = exportFolder.path(name);
      if (format === "jpeg" && step === "high") {
        await exportFolder.moveIn(source, name);
        files.push({ name, path, bytes: plain.byteLength });
      } else {
        const { bytes } = await pipeline.exportPage(source, path, width, height, format, quality);
        files.push({ name, path, bytes });
      }
    } finally {
      if (!keepInput) await workFiles.remove(input);
    }
  }

  try {
    for (const [index, page] of pages.entries()) {
      // oxlint-disable-next-line no-await-in-loop -- Decrypt only one page at a time.
      await writePage(page, index + 1);
    }
    if (format === "pdf") {
      const name = exportFileName(title, "pdf");
      const path = exportFolder.path(name);
      const bytes = await pipeline.writePdf(pdfPages, title, path);
      files.push({ name, path, bytes });
    }
    return files;
  } finally {
    await Promise.all(pdfInputs.map((name) => workFiles.remove(name)));
  }
}
