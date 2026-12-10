import { defaultDatabaseDirectory, openDatabaseAsync } from "expo-sqlite";
import type { SQLiteDatabase } from "expo-sqlite";

const HEX_KEY = /^[0-9a-f]{64}$/;

/** The folder of the database files (a plain path). On iOS it is `Documents/SQLite`. */
export const databaseFolder = () => String(defaultDatabaseDirectory);

/**
 * Opens a SQLCipher database with a raw 256-bit key (64 hexadecimal characters). A raw key skips
 * the key derivation of SQLCipher. Fails when the key does not open the file.
 */
export async function openEncryptedDatabase(name: string, key: string): Promise<SQLiteDatabase> {
  // PRAGMA key does not accept bound parameters. This check keeps other text out of the statement.
  if (!HEX_KEY.test(key)) throw new Error("The database key must be 64 hexadecimal characters.");

  // A cached connection that is already open ignores a new key. Thus each open gets its own connection.
  const db = await openDatabaseAsync(name, { useNewConnection: true });
  try {
    await db.execAsync(`PRAGMA key = "x'${key}'"`);
    // SQLCipher reads the file only at the first statement. A wrong key fails here.
    await db.getFirstAsync("SELECT count(*) FROM sqlite_master");
  } catch (error) {
    await db.closeAsync();
    throw new Error(
      `Cannot open the database "${name}". The key is wrong or the file is damaged.`,
      {
        cause: error,
      },
    );
  }

  return db;
}
