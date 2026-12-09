import { buildRoutingSlip } from "../domain/routing-slip";
import type { SlipStep } from "../domain/routing-slip";
import { formatDay, formatPageCount, formatTime, isSameDay } from "./format";
import type { UtcOffsetAt } from "./format";
import type { DocumentEventLog, DocumentRepository } from "./ports";

export type SlipStepView = {
  /** The place of the step in the trail. The first step is 1. */
  position: number;
  title: string;
  detail: string;
  leavesPhone: boolean;
};

export type DocumentDetail = {
  title: string;
  pagePosition: string;
  steps: SlipStepView[];
  /** The statement at the end of the slip. It says only what the app can prove. */
  closingLine: string;
};

type Deps = {
  documents: DocumentRepository;
  events: DocumentEventLog;
  utcOffsetAt: UtcOffsetAt;
  now: () => Date;
};

/**
 * Writes the two lines of text of one step.
 * `dayShownAt` is the time of the last step before this one that shows its day.
 */
function describeStep(
  { event }: SlipStep,
  dayShownAt: Date | undefined,
  now: Date,
  utcOffsetAt: UtcOffsetAt,
) {
  const time = formatTime(event.occurredAt, utcOffsetAt);
  const dayAndTime = `${formatDay(event.occurredAt, now, utcOffsetAt)}, ${time}`;

  if (event.kind === "captured") {
    return {
      title: "Captured",
      detail: `${formatPageCount(event.pageCount)} · ${dayAndTime}`,
    };
  }

  if (event.kind === "processed") {
    const words = event.wordsFound === 1 ? "1 word found" : `${event.wordsFound} words found`;
    return {
      title: "Cleaned and read on this phone",
      detail: event.shadowsRemoved ? `Shadows removed · ${words}` : words,
    };
  }

  if (event.kind === "encrypted") {
    return { title: "Encrypted on this phone", detail: "Only your passcode opens it" };
  }

  const dayIsKnown =
    dayShownAt !== undefined && isSameDay(dayShownAt, event.occurredAt, utcOffsetAt);
  return {
    title: `Sent to your ${event.routeName}`,
    detail: `${event.host} · ${dayIsKnown ? time : dayAndTime}`,
  };
}

export async function getDocumentDetail(
  { documents, events, utcOffsetAt, now }: Deps,
  id: string,
): Promise<DocumentDetail | null> {
  const document = await documents.findById(id);
  if (document === null) return null;

  const steps: SlipStepView[] = [];
  const today = now();
  let dayShownAt: Date | undefined;

  for (const step of buildRoutingSlip(await events.eventsFor(id))) {
    const { title, detail } = describeStep(step, dayShownAt, today, utcOffsetAt);
    steps.push({ position: steps.length + 1, title, detail, leavesPhone: step.leavesPhone });
    // Only these two kinds show a day, or are on the day that is shown.
    if (step.event.kind === "captured" || step.event.kind === "exported") {
      dayShownAt = step.event.occurredAt;
    }
  }

  const closingLine = steps.some((step) => step.leavesPhone)
    ? "The app sent this scan only to the routes above."
    : "This scan did not leave this phone.";

  return { title: document.title, pagePosition: `1 of ${document.pageCount}`, steps, closingLine };
}
