/// <reference types="bun-types/sqlite" />
import { Database } from "bun:sqlite";

import type { SqlDatabase, SqlValue } from "../application/sql-database";

/**
 * An in-memory SQLite database for tests. It has no SQLCipher, but it runs the same SQL as the
 * app. Only tests import this file.
 */
export function bunSqlDatabase(): SqlDatabase & { closeAsync(): Promise<void> } {
  const db = new Database(":memory:");
  const exec = (sql: string) => {
    db.run(sql);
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
