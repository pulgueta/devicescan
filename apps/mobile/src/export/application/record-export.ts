import type { EventRecorder } from "@/library/application/ports";

import { FOLDER_ROUTE_ID, SHARE_SHEET_ROUTE_ID } from "../domain/route";

type Deps = {
  events: EventRecorder;
  now: () => Date;
};

/** Call this only after the share sheet closes. The app does not know the destination. */
export function recordShare({ events, now }: Deps, documentId: string): Promise<void> {
  return events.append({
    kind: "exported",
    documentId,
    occurredAt: now(),
    routeId: SHARE_SHEET_ROUTE_ID,
    routeName: "share sheet",
    host: "",
  });
}

/** Call this only after the app writes all the files. Do not keep the folder address. */
export function recordSave({ events, now }: Deps, documentId: string): Promise<void> {
  return events.append({
    kind: "exported",
    documentId,
    occurredAt: now(),
    routeId: FOLDER_ROUTE_ID,
    routeName: "folder",
    host: "",
  });
}
