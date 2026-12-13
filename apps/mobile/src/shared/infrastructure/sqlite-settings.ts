import type { SettingStore } from "@/shared/application/settings";
import type { SqlDatabase } from "@/shared/application/sql-database";
import { inQueue, inTransaction } from "@/shared/infrastructure/sql-transaction";

// The SQLite adapter of the settings port, on the table `settings` (schema version 1). Each public
// method uses `inTransaction()` or `inQueue()` one time.

export function sqliteSettingStore(db: SqlDatabase): SettingStore {
  return {
    read: (key) =>
      inQueue(db, async (connection) => {
        const row = await connection.getFirstAsync<{ value: string }>(
          "SELECT value FROM settings WHERE key = ?",
          [key],
        );
        return row?.value ?? null;
      }),
    write: (key, value) =>
      inTransaction(db, async (tx) => {
        await tx.runAsync(
          "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
          [key, value],
        );
      }),
  };
}
