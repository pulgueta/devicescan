import type { RouteRepository } from "../application/ports";
import type { Route } from "../domain/route";

export const paperless: Route = {
  id: "paperless",
  kind: "paperless",
  shortName: "Paperless",
  fullName: "Paperless-ngx",
  host: "paperless.home",
};

export const nas: Route = {
  id: "nas",
  kind: "smb",
  shortName: "NAS",
  fullName: "NAS",
  host: "nas.home",
};

export const sampleRouteRepository: RouteRepository = {
  list: () => Promise.resolve([paperless, nas]),
  findDefault: () => Promise.resolve(paperless),
};
