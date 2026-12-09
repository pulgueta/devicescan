import type { SqlDatabase } from "@/shared/application/sql-database";

/** The part of a database connection that the storage check uses. */
export type CheckDatabase = SqlDatabase & {
  closeAsync(): Promise<void>;
};

export type StorageCheckDeps = {
  /** Opens the check database with the key. Fails when the key is wrong. */
  open(key: string): Promise<CheckDatabase>;
  /** Gives the first 16 bytes of the check database file. */
  fileHeader(): Promise<Uint8Array>;
  /** Removes the check database file, if it exists. */
  remove(): Promise<void>;
  /** Applies the app schema to the open check database, and stores and reads a sample document. */
  checkSchema(db: SqlDatabase): Promise<Omit<StorageCheckItem, "label">>;
  /** Gives a time in milliseconds. */
  now(): number;
};

export type StorageCheckItem = {
  label: string;
  pass: boolean;
  value: string;
};

const DOCUMENT_COUNT = 1000;
const WORDS_PER_DOCUMENT = 200;
const MAX_QUERY_MS = 200;
// The app schema has a table with the name "documents". Thus the search table has another name.
const SEARCH_TABLE = "search_check";
// Each tenth document has this word. It is not in WORDS.
const MARKER = "zephyr";
const WRONG_KEY = "00".repeat(32);
const PLAIN_SQLITE_HEADER = "SQLite format 3\0";
const WORDS = [
  "invoice",
  "account",
  "payment",
  "address",
  "contract",
  "receipt",
  "letter",
  "bank",
  "insurance",
  "policy",
  "number",
  "date",
  "total",
  "amount",
  "tax",
  "rent",
  "service",
  "customer",
  "office",
  "month",
  "year",
  "page",
  "signature",
  "name",
  "street",
  "city",
  "phone",
  "email",
  "balance",
  "charge",
  "credit",
  "debit",
  "period",
  "meter",
  "energy",
  "water",
  "doctor",
  "pharmacy",
  "passport",
  "vehicle",
];
const TAGS = ["receipt", "letter", "contract", "id"];

function documentBody(index: number): string {
  const words = Array.from(
    { length: WORDS_PER_DOCUMENT },
    (_, position) => WORDS[(index * 31 + position * 17) % WORDS.length],
  );
  if (index % 10 === 0) words[WORDS_PER_DOCUMENT / 2] = MARKER;
  return words.join(" ");
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Proves on the device that the encrypted database works: SQLCipher, FTS5, search speed, the app
 * schema with the storage adapters, a wrong key and the file content. The check uses its own database file and removes it at the end.
 */
export async function runStorageCheck(
  deps: StorageCheckDeps,
  key: string,
): Promise<StorageCheckItem[]> {
  const items: StorageCheckItem[] = [];
  const check = async (label: string, run: () => Promise<Omit<StorageCheckItem, "label">>) => {
    try {
      items.push({ label, ...(await run()) });
    } catch (error) {
      items.push({ label, pass: false, value: message(error) });
    }
  };

  await deps.remove();

  let db: CheckDatabase;
  try {
    db = await deps.open(key);
  } catch (error) {
    return [{ label: "Opens with the key", pass: false, value: message(error) }];
  }

  await check("Opens with the key", async () => {
    const [row] = await db.getAllAsync<{ cipher_version: string }>("PRAGMA cipher_version", []);
    return row === undefined
      ? { pass: false, value: "No cipher version" }
      : { pass: true, value: `SQLCipher ${row.cipher_version}` };
  });

  await check("Makes an FTS5 table", async () => {
    await db.execAsync(`CREATE VIRTUAL TABLE ${SEARCH_TABLE} USING fts5(title, tags, body)`);
    return { pass: true, value: "Done" };
  });

  await check("Finds 100 of 1,000 documents", async () => {
    // One statement inserts all documents. It is one call to the native module.
    const indexes = Array.from({ length: DOCUMENT_COUNT }, (_, position) => position + 1);
    await db.runAsync(
      `INSERT INTO ${SEARCH_TABLE} (rowid, title, tags, body) VALUES ${indexes.map(() => "(?, ?, ?, ?)").join(", ")}`,
      indexes.flatMap((index) => [
        index,
        `Document ${index}`,
        `${TAGS[index % TAGS.length]} 2026`,
        documentBody(index),
      ]),
    );

    const start = deps.now();
    const rows = await db.getAllAsync<{ rowid: number }>(
      `SELECT rowid FROM ${SEARCH_TABLE} WHERE ${SEARCH_TABLE} MATCH ?`,
      [MARKER],
    );
    const ms = Math.round(deps.now() - start);

    const expected =
      rows.length === DOCUMENT_COUNT / 10 && rows.every((row) => row.rowid % 10 === 0);
    return { pass: expected && ms <= MAX_QUERY_MS, value: `${rows.length} rows in ${ms} ms` };
  });

  await check("Schema version 1 stores a document, 2 pages and 3 events", () =>
    deps.checkSchema(db),
  );

  await db.closeAsync();

  await check("Refuses a wrong key", async () => {
    try {
      const other = await deps.open(WRONG_KEY);
      await other.closeAsync();
      return { pass: false, value: "Opened" };
    } catch (error) {
      // The adapter keeps the SQLite error in `cause`. Only this error proves that the key was refused.
      const reason = message(error instanceof Error && error.cause ? error.cause : error);
      return { pass: reason.includes("not a database"), value: reason };
    }
  });

  await check("File is not plain SQLite", async () => {
    const header = await deps.fileHeader();
    const text = String.fromCharCode(...header);
    const hex = Array.from(header, (byte) => byte.toString(16).padStart(2, "0")).join(" ");
    return { pass: header.length === 16 && text !== PLAIN_SQLITE_HEADER, value: hex };
  });

  await deps.remove();

  return items;
}
