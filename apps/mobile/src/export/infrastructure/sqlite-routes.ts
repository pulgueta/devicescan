import type { SqlDatabase } from "@/shared/application/sql-database";
import { inQueue } from "@/shared/infrastructure/sql-transaction";

import type { RouteRepository } from "../application/ports";
import type { Route, RouteKind } from "../domain/route";

const KINDS: Record<RouteKind, true> = {
  share: true,
  folder: true,
  webdav: true,
  smb: true,
  sftp: true,
  paperless: true,
};

function isRouteKind(value: string): value is RouteKind {
  return Object.keys(KINDS).includes(value);
}

type RouteRow = Omit<Route, "kind"> & { kind: string };

function toRoute(row: RouteRow): Route {
  if (!isRouteKind(row.kind)) {
    throw new Error(`The column routes.kind has a value that the app does not know: ${row.kind}`);
  }
  return { ...row, kind: row.kind };
}

export function sqliteRouteRepository(db: SqlDatabase): RouteRepository {
  return {
    list: async () => {
      const rows = await inQueue(db, (connection) =>
        connection.getAllAsync<RouteRow>(
          `SELECT id, kind, short_name AS shortName, full_name AS fullName, host
           FROM routes ORDER BY id`,
          [],
        ),
      );
      return rows.map(toRoute);
    },
    findDefault: async () => null,
  };
}
