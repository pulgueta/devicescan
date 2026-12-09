import type { DocumentEvent } from "./document-event";

export type SlipStep = {
  event: DocumentEvent;
  leavesPhone: boolean;
};

/** Builds the routing slip of one document: its events in time order, each as one step. */
export function buildRoutingSlip(events: readonly DocumentEvent[]): SlipStep[] {
  // Hermes has no `Array#toSorted`, thus the sort is on a copy.
  return [...events]
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())
    .map((event) => ({ event, leavesPhone: event.kind === "exported" }));
}
