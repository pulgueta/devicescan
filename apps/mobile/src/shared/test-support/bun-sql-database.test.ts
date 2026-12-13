import { describe, expect, test } from "bun:test";

import { bunSqlDatabase } from "./bun-sql-database";

describe("bunSqlDatabase execAsync", () => {
  test("stops a batch at the first statement that fails, as expo-sqlite does", async () => {
    const db = bunSqlDatabase();

    const error = await db
      .execAsync(
        "CREATE TABLE t (x INTEGER UNIQUE); INSERT INTO t VALUES (1); INSERT INTO t VALUES (1); INSERT INTO t VALUES (2);",
      )
      .catch((caught: unknown) => caught);

    expect(String(error)).toContain("UNIQUE constraint failed");
    expect(await db.getAllAsync("SELECT x FROM t", [])).toEqual([{ x: 1 }]);
  });

  test("runs a trigger with semicolons in its body as one statement", async () => {
    const db = bunSqlDatabase();

    await db.execAsync(`
      CREATE TABLE t (x INTEGER);
      -- A comment between statements.
      CREATE TRIGGER t_no_delete BEFORE DELETE ON t
      BEGIN
        SELECT RAISE(ABORT, 'No delete.');
      END;
      INSERT INTO t VALUES (1);
    `);

    const error = await db.execAsync("DELETE FROM t").catch((caught: unknown) => caught);
    expect(String(error)).toContain("No delete.");
    expect(await db.getAllAsync("SELECT x FROM t", [])).toEqual([{ x: 1 }]);
  });
});
