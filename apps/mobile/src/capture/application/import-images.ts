import { formatPageCount } from "@/library/application/format";

import type { Batch } from "./batch";
import type { ImportResult } from "./import-photo";
import type { PhotoPicker } from "./ports";

export type ImportSource = "photos" | "files";

/** Each item puts one photo in the work folder only when its page starts. */
export type ImagePicker = {
  pick(multiple: boolean): Promise<PhotoPicker[]>;
  clear(): Promise<void>;
};

export type ImportControl = {
  progress(page: number, total: number): void;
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

export async function importImages(
  picker: ImagePicker,
  add: (photo: PhotoPicker, retakeOf?: string) => Promise<ImportResult>,
  control: ImportControl,
  retakeOf?: string,
): Promise<ImageImportResult> {
  try {
    const items = await picker.pick(retakeOf === undefined);
    const [first] = items;
    if (!first) return { outcome: "cancelled" };
    const total = pageCount(items);
    if (total > 100) {
      return {
        outcome: "summary",
        text: `These files have ${total} pages. Import up to 100 pages at a time.`,
      };
    }
    if (total === 1 || retakeOf !== undefined) {
      control.progress(1, 1);
      return await add(first, retakeOf);
    }

    let done = 0;
    let skipped = 0;
    let firstPageId: string | undefined;
    for (const [index, photo] of items.entries()) {
      if (control.stopped()) break;
      control.progress(index + 1, total);
      // oxlint-disable-next-line no-await-in-loop -- Store each page before the next page starts.
      const result = await add(photo);
      if (result.outcome === "added") {
        firstPageId ??= result.batch.pages.at(-1)?.id;
        done++;
        control.added(result.batch);
      } else if (
        result.outcome === "failed" &&
        (result.reason === "unsupported" || result.reason === "too-large")
      ) {
        skipped++;
      } else {
        // A failure to store a page is not a bad photo. Do not start another write.
        return result;
      }
    }
    const stopped = done + skipped < total;
    return {
      outcome: "summary",
      text: importSummary(done, skipped, stopped),
      ...(firstPageId === undefined
        ? {}
        : { review: { pageId: firstPageId, imported: done, skipped, stopped: Number(stopped) } }),
    };
  } catch (error) {
    return {
      outcome: "failed",
      reason: "other",
      message: error instanceof Error ? error.message : String(error),
    };
  } finally {
    // The next app start also removes copies if this step fails.
    await picker.clear().catch(() => undefined);
  }
}

/** At this time, each selected image gives one page. */
function pageCount(items: PhotoPicker[]) {
  return items.length;
}

export function importSummary(done: number, skipped: number, stopped: boolean) {
  const start = stopped ? "Import stopped. " : "";
  const end =
    skipped === 0 ? "" : ` The app could not open ${skipped} ${skipped === 1 ? "file" : "files"}.`;
  return `${start}${formatPageCount(done)} imported.${end}`;
}
