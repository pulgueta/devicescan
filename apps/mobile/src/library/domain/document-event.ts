type EventBase = {
  documentId: string;
  occurredAt: Date;
};

/** Where the pages of a capture came from: the camera of the app, or an import of a photo. */
export type CaptureSource = "camera" | "import";

/**
 * One entry in the event log of a document. The log is append-only.
 * An export does not prove that the document left the phone.
 */
export type DocumentEvent =
  | (EventBase & { kind: "captured"; pageCount: number; source: CaptureSource })
  | (EventBase & {
      kind: "processed";
      shadowsRemoved: boolean;
      /** The number of words that text recognition found. Absent when no text recognition ran. */
      wordsFound?: number;
    })
  | (EventBase & { kind: "encrypted" })
  | (EventBase & {
      kind: "exported";
      routeId: string;
      /** The full name of the route at the time of the export. The route can change later. */
      routeName: string;
      host: string;
    });
