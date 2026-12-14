export const SHARE_SHEET_ROUTE_ID = "share-sheet";
export const FOLDER_ROUTE_ID = "folder";

export type RouteKind = "share" | "folder" | "webdav" | "smb" | "sftp" | "paperless";

/**
 * A destination for an export. A document with no route stays on the phone:
 * "phone only" is the absence of a route, not a route.
 */
export type Route = {
  id: string;
  kind: RouteKind;
  shortName: string;
  fullName: string;
  host: string;
};
