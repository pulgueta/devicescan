import type { RouteRepository } from "@/export/application/ports";

import { filterDocuments } from "../domain/document";
import type { LibraryFilter } from "../domain/document";
import { formatDayMonth, formatPageCount } from "./format";
import type { UtcOffsetAt } from "./format";
import type { DocumentRepository } from "./ports";

export type { LibraryFilter };

export type LibraryRow = {
  id: string;
  title: string;
  detail: string;
  routeTag: string;
  leftPhone: boolean;
};

type Deps = {
  documents: DocumentRepository;
  routes: RouteRepository;
  utcOffsetAt: UtcOffsetAt;
};

export async function listLibraryRows(
  { documents, routes, utcOffsetAt }: Deps,
  filter: LibraryFilter,
): Promise<LibraryRow[]> {
  const [allDocuments, allRoutes] = await Promise.all([documents.list(), routes.list()]);
  const shortNames = new Map(allRoutes.map((route) => [route.id, route.shortName]));

  return filterDocuments(allDocuments, filter).map(
    ({ id, title, pageCount, createdAt, routeId }) => ({
      id,
      title,
      detail: `${formatPageCount(pageCount)} · ${formatDayMonth(createdAt, utcOffsetAt)}`,
      routeTag:
        routeId === null ? "Phone only" : `Phone → ${shortNames.get(routeId) ?? "Removed route"}`,
      leftPhone: routeId !== null,
    }),
  );
}
