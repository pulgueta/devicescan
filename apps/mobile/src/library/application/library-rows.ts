import type { RouteRepository } from "@/export/application/ports";

import { filterDocuments } from "../domain/document";
import type { LibraryFilter } from "../domain/document";
import { formatDayMonth, formatPageCount } from "./format";
import type { UtcOffsetAt } from "./format";
import { thumbnailFileOf } from "./page-file-names";
import type { DocumentRepository } from "./ports";

export type { LibraryFilter };

export type LibraryRow = {
  id: string;
  title: string;
  detail: string;
  routeTag: string;
  leftPhone: boolean;
  /** The encrypted thumbnail of the first page. `null` when the document has no page. */
  thumbnailFile: string | null;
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
    ({ id, title, pageCount, createdAt, routeId, firstPageFile }) => ({
      id,
      title,
      detail: `${formatPageCount(pageCount)} · ${formatDayMonth(createdAt, utcOffsetAt)}`,
      routeTag:
        routeId === null ? "Phone only" : `Phone → ${shortNames.get(routeId) ?? "Removed route"}`,
      leftPhone: routeId !== null,
      thumbnailFile: firstPageFile === null ? null : thumbnailFileOf(firstPageFile),
    }),
  );
}
