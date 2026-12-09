type EventBase = {
  documentId: string;
  occurredAt: Date;
};

/**
 * One entry in the event log of a document. The log is append-only.
 * Only an `exported` event sends the document out of the phone.
 */
export type DocumentEvent =
  | (EventBase & { kind: "captured"; pageCount: number })
  | (EventBase & { kind: "processed"; shadowsRemoved: boolean; wordsFound: number })
  | (EventBase & { kind: "encrypted" })
  | (EventBase & {
      kind: "exported";
      routeId: string;
      /** The full name of the route at the time of the export. The route can change later. */
      routeName: string;
      host: string;
    });
