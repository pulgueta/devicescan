import { isTargetSize } from "../domain/options";
import type {
  ExportChoices,
  ExportFormat,
  ExportResult,
  PageSize,
  Quality,
} from "./document-files";

export type SheetFields = {
  format: ExportFormat;
  pageSize: PageSize;
  size: Quality | "target";
  target: string;
};

export const FORMATS = [
  { id: "pdf", label: "PDF" },
  { id: "jpeg", label: "JPEG" },
  { id: "png", label: "PNG" },
] as const;

const PAGE_SIZES = [
  { id: "fit", label: "Fit to image" },
  { id: "a4", label: "A4" },
  { id: "letter", label: "Letter" },
] as const;

export const SIZES = [
  { id: "small", label: "Small" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
  { id: "target", label: "Target size" },
] as const;

export function pageSizesFor(format: ExportFormat) {
  return format === "pdf" ? PAGE_SIZES : null;
}

export function fieldsFrom({ format, pageSize, size }: ExportChoices): SheetFields {
  return {
    format,
    pageSize,
    size: size.kind === "quality" ? size.quality : "target",
    target: size.kind === "target" ? String(size.megabytes) : "",
  };
}

function decimal(text: string) {
  return text.trim().replace(",", ".");
}

export function choicesFrom({ format, pageSize, size, target }: SheetFields): ExportChoices | null {
  if (size !== "target") return { format, pageSize, size: { kind: "quality", quality: size } };
  const text = decimal(target);
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const megabytes = Number(text);
  return isTargetSize(megabytes) ? { format, pageSize, size: { kind: "target", megabytes } } : null;
}

/** Keep the PDF page size in the settings. Use Fit only for the image files. */
export function choicesForFiles(choices: ExportChoices): ExportChoices {
  return choices.format === "pdf" ? choices : { ...choices, pageSize: "fit" };
}

const BYTES_PER_TENTH_MB = 100_000;

export function sizeText(bytes: number) {
  if (bytes < BYTES_PER_TENTH_MB) return "Less than 0.1 MB";
  return (Math.round(bytes / BYTES_PER_TENTH_MB) / 10).toFixed(1) + " MB";
}

export function resultLines(result: ExportResult, target: string) {
  if (result.kind === "too-large") {
    const smallest = (Math.ceil(result.smallestBytes / BYTES_PER_TENTH_MB) / 10).toFixed(1);
    return {
      title: "The file is too large",
      detail: `The file cannot be ${decimal(target)} MB or less. The smallest file is ${smallest} MB.`,
    };
  }
  const { files, totalBytes } = result;
  const first = files[0];
  if (files.length === 1 && first) {
    return { title: "The file is ready.", detail: `${first.name}, ${sizeText(first.bytes)}` };
  }
  return {
    title: `The ${files.length} files are ready.`,
    detail: `${sizeText(totalBytes)} in total`,
  };
}

export function shareHint(format: ExportFormat, pageCount: number) {
  return format !== "pdf" && pageCount > 1
    ? "To share more than one image, save them to a folder."
    : null;
}

export function savedMessage(count: number) {
  return count === 1 ? "The file is saved." : "The files are saved.";
}

export const FAILURES = {
  export: { title: "The export did not work", detail: "No file was made. Try again." },
  share: { title: "The share sheet did not open", detail: "No file was shared. Try again." },
  save: { title: "The files were not saved", detail: "No file was saved. Try again." },
};
