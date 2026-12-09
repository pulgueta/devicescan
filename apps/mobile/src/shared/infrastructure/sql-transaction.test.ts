import { beforeEach, describe, expect, test } from "bun:test";

import { bunSqlDatabase } from "../test-support/bun-sql-database";
import { inQueue, inTransaction } from "./sql-transaction";

let db: ReturnType<typeof bunSqlDatabase>;

beforeEach(async () => {
  db = bunSqlDatabase();
  await db.execAsync("CREATE TABLE notes (text TEXT NOT NULL)");
});

const notes = async () =>
  (await db.getAllAsync<{ text: string }>("SELECT text FROM notes ORDER BY rowid", [])).map(
    (row) => row.text,
  );

describe("inTransaction", () => {
  test("runs the calls on one connection in order, one at a time", async () => {
    const steps: string[] = [];
    const task = (name: string, delay: number) =>
      inTransaction(db, async (tx) => {
        steps.push(`start ${name}`);
        await new Promise((resolve) => setTimeout(resolve, delay));
        await tx.runAsync("INSERT INTO notes (text) VALUES (?)", [name]);
        steps.push(`end ${name}`);
      });

    await Promise.all([task("a", 20), task("b", 0), task("c", 5)]);

    expect(steps).toEqual(["start a", "end a", "start b", "end b", "start c", "end c"]);
    expect(await notes()).toEqual(["a", "b", "c"]);
  });

  test("rolls back a task that fails, and then runs the next call", async () => {
    const failed = inTransaction(db, async (tx) => {
      await tx.runAsync("INSERT INTO notes (text) VALUES (?)", ["lost"]);
      throw new Error("The task failed.");
    });
    const next = inTransaction(db, async (tx) => {
      await tx.runAsync("INSERT INTO notes (text) VALUES (?)", ["kept"]);
    });

    expect(await failed.catch(String)).toContain("The task failed.");
    await next;
    expect(await notes()).toEqual(["kept"]);
  });

  test("gives the task a handle that cannot start a transaction", async () => {
    let keys: string[] = [];
    await inTransaction(db, async (tx) => {
      keys = Object.keys(tx);
    });

    expect(keys.toSorted()).toEqual(["execAsync", "getAllAsync", "getFirstAsync", "runAsync"]);
  });

  test("keeps the error of the task when the rollback also fails", async () => {
    const error = await inTransaction(db, async (tx) => {
      // After this statement, no transaction is open. Thus the ROLLBACK of the test database fails.
      await tx.execAsync("ROLLBACK");
      throw new Error("The first error.");
    }).catch(String);

    expect(error).toContain("The first error.");
  });
});

describe("inQueue", () => {
  test("waits for an open transaction, and does not see the rows of a rollback", async () => {
    const inserted = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const failed = inTransaction(db, async (tx) => {
      await tx.runAsync("INSERT INTO notes (text) VALUES (?)", ["not committed"]);
      inserted.resolve();
      await gate.promise;
      throw new Error("The save failed.");
    });
    // The read starts while the transaction is open and has a row that is not committed.
    await inserted.promise;
    const read = inQueue(db, (connection) =>
      connection.getAllAsync<{ text: string }>("SELECT text FROM notes", []),
    );

    gate.resolve();

    expect(await failed.catch(String)).toContain("The save failed.");
    expect(await read).toEqual([]);
  });

  test("gives the result of the task", async () => {
    await inTransaction(db, async (tx) => {
      await tx.runAsync("INSERT INTO notes (text) VALUES (?)", ["one"]);
    });

    expect(
      await inQueue(db, (connection) =>
        connection.getFirstAsync<{ n: number }>("SELECT count(*) AS n FROM notes", []),
      ),
    ).toEqual({ n: 1 });
  });
});
