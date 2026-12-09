import type { SqlDatabase, SqlStatements } from "../application/sql-database";

const queues = new WeakMap<SqlDatabase, Promise<unknown>>();

/**
 * Runs `run` after all previous tasks on the same connection are complete. `withTransactionAsync()`
 * of expo-sqlite is a plain BEGIN and COMMIT on the one connection. Thus, without this queue, a
 * second transaction can start in an open transaction, and a read can see rows that a rollback
 * then removes.
 */
function enqueue<T>(db: SqlDatabase, run: () => Promise<T>): Promise<T> {
  const previous = queues.get(db) ?? Promise.resolve();
  const next = previous.then(run);
  // The next task waits for this one, also when this one fails.
  queues.set(
    db,
    next.catch(() => undefined),
  );
  return next;
}

/** The statements of `db` without `withTransactionAsync()`. */
function statementsOf(db: SqlDatabase): SqlStatements {
  return {
    execAsync: (sql) => db.execAsync(sql),
    runAsync: (sql, params) => db.runAsync(sql, params),
    getFirstAsync: (sql, params) => db.getFirstAsync(sql, params),
    getAllAsync: (sql, params) => db.getAllAsync(sql, params),
  };
}

/**
 * Runs `task` in a transaction on `db`, in the queue of the connection. Use it for each write.
 *
 * In `task`, use only the handle `tx`. Do not call `inTransaction()`, `inQueue()` or a port method
 * in `task`: that call waits for `task`, and `task` waits for that call, so neither completes.
 */
export function inTransaction(
  db: SqlDatabase,
  task: (tx: SqlStatements) => Promise<void>,
): Promise<void> {
  return enqueue(db, () => db.withTransactionAsync(() => task(statementsOf(db))));
}

/**
 * Runs `task` on `db`, in the queue of the connection, without a transaction. Use it for each read
 * and each PRAGMA, so that it never runs in an open transaction. The rule of `inTransaction()`
 * about the handle also applies here.
 */
export function inQueue<T>(db: SqlDatabase, task: (connection: SqlStatements) => Promise<T>) {
  return enqueue(db, () => task(statementsOf(db)));
}
