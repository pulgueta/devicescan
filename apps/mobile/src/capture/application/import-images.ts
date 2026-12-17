import { formatPageCount } from "@/library/application/format";
import { removeEach } from "@/shared/application/remove-each";

import type { Batch } from "./batch";
import { ImportFileError } from "./document-import";
import type { DocumentImport } from "./document-import";
import { importContent } from "./import-content";
import { addOrRetake, addPageToBatch, importErrorReason } from "./import-photo";
import type { ImportPhotoDeps, ImportResult } from "./import-photo";
import type { PhotoPicker } from "./ports";

export type ImportSource = "photos" | "files";

/** Each item gives a local copy. The provider keeps the original. */
export type ImagePicker = {
  pick(multiple: boolean): Promise<PhotoPicker[]>;
  clear(): Promise<void>;
};

export type ImportControl = {
  progress(page: number, total: number, singlePhoto: boolean): void;
  stopped(): boolean;
  added(batch: Batch): void;
};

export type ImportReview = { pageId: string; imported: number; skipped: number; stopped: number };

export type ImageImportResult =
  | ImportResult
  | {
      outcome: "summary";
      text: string;
      review?: ImportReview;
    };

type ImportDeps = ImportPhotoDeps & {
  header(name: string): Promise<Uint8Array>;
  documents: DocumentImport;
};

type Item = {
  name: string;
  type: Exclude<ReturnType<typeof importContent>, "unsupported">;
  count: number;
};

async function inspect(deps: ImportDeps, name: string, retake: boolean): Promise<Item> {
  const type = importContent(await deps.header(name));
  if (type === "unsupported" || (type === "pdf" && retake))
    throw new ImportFileError("unsupported");
  if (type !== "pdf") return { name, type, count: 1 };
  const { pageCount, isLocked } = await deps.documents.pdfInfo(deps.workFiles.path(name));
  if (isLocked) throw new ImportFileError("locked");
  if (pageCount < 1) throw new ImportFileError("unsupported");
  return { name, type, count: pageCount };
}

async function addPage(deps: ImportDeps, item: Item, index: number, retakeOf?: string) {
  const { workFiles, documents } = deps;
  if (item.type !== "pdf" && item.type !== "heif") {
    return addOrRetake(deps, item.name, "import", retakeOf);
  }
  const name = deps.newId() + "-original.jpg";
  const input = workFiles.path(item.name);
  const output = workFiles.path(name);
  try {
    if (item.type === "pdf") {
      const size = await documents.renderPdfPage(input, index, output);
      return await addPageToBatch(deps, name, "import", size);
    }
    await documents.convertToJpeg(input, output);
    return await addOrRetake(deps, name, "import", retakeOf);
  } catch (error) {
    // A native write can stop after the first bytes.
    await removeEach([name], (file) => workFiles.remove(file));
    throw error;
  }
}

function failure(error: unknown) {
  const reason =
    error instanceof ImportFileError
      ? error.code === "locked"
        ? "unsupported"
        : error.code
      : importErrorReason(error);
  return {
    outcome: "failed",
    reason,
    message: error instanceof Error ? error.message : String(error),
  } as const;
}

export async function importImages(
  picker: ImagePicker,
  deps: ImportDeps,
  control: ImportControl,
  retakeOf?: string,
): Promise<ImageImportResult> {
  const pending = new Set<string>();
  const remove = async (name: string) => {
    await deps.workFiles.remove(name);
    pending.delete(name);
  };
  try {
    const picks = await picker.pick(retakeOf === undefined);
    if (!picks.length) return { outcome: "cancelled" };
    const items: Item[] = [];
    let skipped = 0;
    let total = 0;
    // oxlint-disable no-await-in-loop -- Copy and count one file at a time, in the order of the picker.
    for (const pick of picks) {
      let name: string | null = null;
      try {
        name = await pick.pickPhoto();
        if (!name) continue;
        pending.add(name);
        const item = await inspect(deps, name, retakeOf !== undefined);
        items.push(item);
        total += item.count;
      } catch (error) {
        if (name) await removeEach([name], remove);
        if (picks.length === 1 && error instanceof ImportFileError && error.code === "locked")
          return { outcome: "summary", text: "This PDF has a password. The app cannot open it." };
        if (retakeOf !== undefined || (!name && failure(error).reason === "other"))
          return failure(error);
        skipped++;
      }
    }
    if (total > 100) {
      return {
        outcome: "summary",
        text: `These files have ${total} pages. Import up to 100 pages at a time.`,
      };
    }
    let done = 0;
    let offset = 0;
    let stopped = false;
    let firstPageId: string | undefined;
    files: for (const item of items) {
      const singlePhoto = picks.length === 1 && item.type !== "pdf";
      for (let index = 0; index < item.count; index++) {
        if (control.stopped()) {
          stopped = true;
          break files;
        }
        control.progress(offset + index + 1, total, singlePhoto);
        let batch: Batch;
        try {
          batch = await addPage(deps, item, index, retakeOf);
        } catch (error) {
          const result = failure(error);
          if (singlePhoto || result.reason === "other") return result;
          // Keep the pages already in the draft. Count the file only once.
          skipped++;
          break;
        }
        if (singlePhoto) return { outcome: "added", batch };
        firstPageId ??= batch.pages.at(-1)?.id;
        done++;
        control.added(batch);
      }
      offset += item.count;
      await removeEach([item.name], remove);
    }
    // oxlint-enable no-await-in-loop
    return {
      outcome: "summary",
      text: importSummary(done, skipped, stopped),
      ...(firstPageId === undefined
        ? {}
        : { review: { pageId: firstPageId, imported: done, skipped, stopped: Number(stopped) } }),
    };
  } catch (error) {
    return failure(error);
  } finally {
    await removeEach([...pending], remove);
    await picker.clear().catch(() => undefined);
  }
}

export function importSummary(done: number, skipped: number, stopped: boolean) {
  const start = stopped ? "Import stopped. " : "";
  const end =
    skipped === 0 ? "" : ` The app could not open ${skipped} ${skipped === 1 ? "file" : "files"}.`;
  return `${start}${formatPageCount(done)} imported.${end}`;
}
