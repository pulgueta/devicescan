/** A value that a SQL statement can bind or give. */
export type SqlValue = string | number | null;

/** The statements that a task can run on a connection. It cannot start a transaction. */
export type SqlStatements = {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: SqlValue[]): Promise<unknown>;
  getFirstAsync<T>(sql: string, params: SqlValue[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params: SqlValue[]): Promise<T[]>;
};

/**
 * The part of a SQLite connection that the storage adapters use. The `expo-sqlite` database
 * matches this type. The tests use an in-memory `bun:sqlite` database.
 */
export type SqlDatabase = SqlStatements & {
  /**
   * Runs `task` between `BEGIN` and `COMMIT` on this connection, and rolls back when `task` fails.
   * Do not use `withExclusiveTransactionAsync()` of `expo-sqlite`: it opens a connection without
   * the database key.
   */
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
};
