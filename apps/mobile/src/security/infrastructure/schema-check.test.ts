import { describe, expect, test } from "bun:test";

import { migrate } from "@/shared/infrastructure/migrations";
import { bunSqlDatabase } from "@/shared/test-support/bun-sql-database";

import { checkSchema } from "./schema-check";

describe("checkSchema", () => {
  test("stores a document, 2 pages and 3 events with schema version 3", async () => {
    expect(await checkSchema(bunSqlDatabase())).toEqual({
      pass: true,
      value: "Version 3, 2 pages in order, 3 events in order, route check-route",
    });
  });

  test("fails when the connection does not turn on recursive triggers", async () => {
    const db = bunSqlDatabase();
    const execAsync = db.execAsync.bind(db);
    // Stands for a connection that ignores the statement.
    db.execAsync = async (sql) => (sql.includes("recursive_triggers") ? undefined : execAsync(sql));

    expect(await checkSchema(db)).toEqual({
      pass: false,
      value:
        "Version 3, 2 pages in order, 3 events in order, route check-route, recursive triggers off",
    });
  });

  test("fails when the event log accepts an update", async () => {
    const db = bunSqlDatabase();
    await migrate(db);
    await db.execAsync("DROP TRIGGER document_events_no_update");

    expect(await checkSchema(db)).toEqual({
      pass: false,
      value:
        "Version 3, 2 pages in order, 3 events in order, route check-route, update not refused",
    });
  });

  test("fails on a database from a newer version of the app", async () => {
    const db = bunSqlDatabase();
    await db.execAsync("PRAGMA user_version = 9");

    const error = await checkSchema(db).catch(String);

    expect(error).toContain("schema version 9");
  });
});
