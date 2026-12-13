/// <reference types="bun-types/sqlite" />
import { Database } from "bun:sqlite";

import type { SqlDatabase, SqlValue } from "../application/sql-database";

/**
 * Runs the statements of a batch one at a time and stops at the first error, as `execAsync()` of
 * expo-sqlite does. `Database.run()` of bun:sqlite (1.4.3 on Linux) continues after a statement
 * that fails when it runs, and gives no error. The batch must not have a semicolon in a comment or
 * in a string.
 */
function execBatch(db: Database, sql: string) {
  let pending = "";
  for (const part of sql.split(";")) {
    pending += `${part};`;
    if (pending.replace(/--[^\n]*/g, "").trim() === ";") {
      pending = "";
      continue;
    }
    let statement: ReturnType<Database["prepare"]>;
    try {
      statement = db.prepare(pending);
    } catch (error) {
      // A trigger body holds semicolons. Add the next part until the statement is complete.
      if (error instanceof Error && error.message.includes("incomplete input")) continue;
      throw error;
    }
    try {
      statement.run();
    } finally {
      statement.finalize();
    }
    pending = "";
  }
  if (pending !== "") {
    throw new Error(`The SQL batch ends with an incomplete statement: ${pending}`);
  }
}

/**
 * An in-memory SQLite database for tests. It has no SQLCipher, but it runs the same SQL as the
 * app. Only tests import this file.
 */
export function bunSqlDatabase(): SqlDatabase & { closeAsync(): Promise<void> } {
  const db = new Database(":memory:");
  const exec = (sql: string) => {
    execBatch(db, sql);
  };

  return {
    execAsync: async (sql) => exec(sql),
    runAsync: async (sql, params) => db.query(sql).run(...params),
    getFirstAsync: async <T>(sql: string, params: SqlValue[]) =>
      db.query<T, SqlValue[]>(sql).get(...params),
    getAllAsync: async <T>(sql: string, params: SqlValue[]) =>
      db.query<T, SqlValue[]>(sql).all(...params),
    // The same steps as `withTransactionAsync()` of expo-sqlite 58.
    withTransactionAsync: async (task) => {
      exec("BEGIN");
      try {
        await task();
        exec("COMMIT");
      } catch (error) {
        try {
          exec("ROLLBACK");
        } catch {
          // SQLite can end the transaction itself after some errors. Keep the first error.
        }
        throw error;
      }
    },
    closeAsync: async () => db.close(),
  };
}
