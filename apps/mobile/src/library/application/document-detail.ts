import { FOLDER_ROUTE_ID, SHARE_SHEET_ROUTE_ID } from "@/export/domain/route";

import type { Page } from "../domain/page";
import { buildRoutingSlip } from "../domain/routing-slip";
import type { SlipStep } from "../domain/routing-slip";
import { formatDay, formatPageCount, formatTime, isSameDay } from "./format";
import type { UtcOffsetAt } from "./format";
import { thumbnailFileOf } from "./page-file-names";
import type { DocumentEventLog, DocumentRepository, DocumentStore } from "./ports";

export type SlipStepView = {
  /** The place of the step in the trail. The first step is 1. */
  position: number;
  title: string;
  detail: string;
  leavesPhone: boolean;
};

export type DocumentPage = Pick<
  Page,
  "id" | "imageFile" | "filter" | "filterIntensity" | "rotation"
> & {
  thumbnailFile: string;
  hasOriginal: boolean;
  noOutlineFound: boolean;
};

export type DocumentDetail = {
  title: string;
  pagePosition: string;
  /** The name of the encrypted image file of the first page. `null` when the document has no page. */
  pageFile: string | null;
  pages: DocumentPage[];
  steps: SlipStepView[];
  /** The statement at the end of the slip. It says only what the app can prove. */
  closingLine: string;
};

type Deps = {
  documents: DocumentRepository & Pick<DocumentStore, "pagesOf">;
  events: DocumentEventLog;
  utcOffsetAt: UtcOffsetAt;
  now: () => Date;
};

type ExportKind = "share" | "folder" | "other";

/**
 * Writes the two lines of text of one step.
 * `dayShownAt` is the time of the last step before this one that shows its day.
 */
function describeStep(
  { event }: SlipStep,
  dayShownAt: Date | undefined,
  now: Date,
  utcOffsetAt: UtcOffsetAt,
): { title: string; detail: string; exportKind?: ExportKind } {
  const time = formatTime(event.occurredAt, utcOffsetAt);
  const dayAndTime = `${formatDay(event.occurredAt, now, utcOffsetAt)}, ${time}`;

  if (event.kind === "captured") {
    return {
      title: event.source === "import" ? "Imported" : "Captured",
      detail: `${formatPageCount(event.pageCount)} · ${dayAndTime}`,
    };
  }

  if (event.kind === "processed") {
    // The step says "read" only when text recognition ran and gave a word count.
    const { wordsFound } = event;
    const words =
      wordsFound === undefined
        ? undefined
        : wordsFound === 1
          ? "1 word found"
          : `${wordsFound} words found`;
    const parts = [event.shadowsRemoved ? "Shadows removed" : undefined, words].filter(
      (part) => part !== undefined,
    );
    return {
      title: words === undefined ? "Cleaned on this phone" : "Cleaned and read on this phone",
      // With nothing more to say, the detail is the time of the step.
      detail: parts.length > 0 ? parts.join(" · ") : time,
    };
  }

  if (event.kind === "encrypted") {
    return { title: "Encrypted on this phone", detail: "The key stays on this phone" };
  }

  if (event.routeId === SHARE_SHEET_ROUTE_ID) {
    return { title: "Shared through the share sheet", detail: time, exportKind: "share" };
  }
  if (event.routeId === FOLDER_ROUTE_ID) {
    return { title: "Saved to a folder that you picked", detail: time, exportKind: "folder" };
  }

  const dayIsKnown =
    dayShownAt !== undefined && isSameDay(dayShownAt, event.occurredAt, utcOffsetAt);
  return {
    exportKind: "other",
    title: `Sent to your ${event.routeName}`,
    detail: `${event.host} · ${dayIsKnown ? time : dayAndTime}`,
  };
}

function closingLineFor(kinds: ReadonlySet<ExportKind>): string {
  if (kinds.size === 0) return "This scan did not leave this phone.";

  const lines: string[] = [];
  if (kinds.has("share")) {
    lines.push(
      "The app gave this scan to the share sheet. It does not know where the scan went after that.",
    );
  }
  if (kinds.has("folder")) {
    lines.push(
      "The app saved this scan to a folder that you picked. It does not know if that folder is on this phone.",
    );
  }
  if (kinds.has("other")) lines.push("The app sent this scan only to the routes above.");
  return lines.join(" ");
}

export async function getDocumentDetail(
  { documents, events, utcOffsetAt, now }: Deps,
  id: string,
): Promise<DocumentDetail | null> {
  const document = await documents.findById(id);
  if (document === null) return null;

  const steps: SlipStepView[] = [];
  const exportKinds = new Set<ExportKind>();
  const today = now();
  let dayShownAt: Date | undefined;

  for (const step of buildRoutingSlip(await events.eventsFor(id))) {
    const { title, detail, exportKind } = describeStep(step, dayShownAt, today, utcOffsetAt);
    steps.push({ position: steps.length + 1, title, detail, leavesPhone: step.leavesPhone });
    if (exportKind !== undefined) exportKinds.add(exportKind);
    // The share sheet and the folder show only the time.
    if (step.event.kind === "captured" || exportKind === "other") {
      dayShownAt = step.event.occurredAt;
    }
  }

  return {
    title: document.title,
    pagePosition: `1 of ${document.pageCount}`,
    pageFile: document.firstPageFile,
    pages: (await documents.pagesOf(id)).map((page) => ({
      id: page.id,
      imageFile: page.imageFile,
      thumbnailFile: thumbnailFileOf(page.imageFile),
      filter: page.filter,
      filterIntensity: page.filterIntensity,
      rotation: page.rotation,
      hasOriginal: page.originalFile !== null,
      noOutlineFound: page.noOutlineFound === true,
    })),
    steps,
    closingLine: closingLineFor(exportKinds),
  };
}
