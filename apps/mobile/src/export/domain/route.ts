export type RouteKind = "folder" | "webdav" | "smb" | "sftp" | "paperless";

/**
 * A destination that the user owns. A document with no route stays on the phone:
 * "phone only" is the absence of a route, not a route.
 */
export type Route = {
  id: string;
  kind: RouteKind;
  shortName: string;
  fullName: string;
  host: string;
};
