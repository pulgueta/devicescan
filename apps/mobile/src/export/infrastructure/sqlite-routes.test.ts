import { expect, test } from "bun:test";

import { migrate } from "@/shared/infrastructure/migrations";
import { bunSqlDatabase } from "@/shared/test-support/bun-sql-database";

import { sqliteRouteRepository } from "./sqlite-routes";

test("lists the two fixed routes and has no default route", async () => {
  const db = bunSqlDatabase();
  await migrate(db);
  const routes = sqliteRouteRepository(db);

  expect(await routes.findDefault()).toBeNull();
  expect(await routes.list()).toEqual([
    { id: "folder", kind: "folder", shortName: "Folder", fullName: "folder", host: "" },
    {
      id: "share-sheet",
      kind: "share",
      shortName: "Share sheet",
      fullName: "share sheet",
      host: "",
    },
  ]);
});

test("reads other routes from the database", async () => {
  const db = bunSqlDatabase();
  await migrate(db);
  await db.execAsync("INSERT INTO routes VALUES ('nas', 'smb', 'NAS', 'Home NAS', 'nas.home')");

  expect(await sqliteRouteRepository(db).list()).toContainEqual({
    id: "nas",
    kind: "smb",
    shortName: "NAS",
    fullName: "Home NAS",
    host: "nas.home",
  });
});

test("refuses a route kind that the app does not know", async () => {
  const db = bunSqlDatabase();
  await migrate(db);
  await db.execAsync("UPDATE routes SET kind = 'unknown' WHERE id = 'folder'");

  expect(await sqliteRouteRepository(db).list().catch(String)).toContain("routes.kind");
});
