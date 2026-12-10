import type { PageFiles } from "@/library/application/ports";
import type { BackupExclusion } from "@/shared/application/backup-exclusion";
import type { SqlDatabase } from "@/shared/application/sql-database";

import { AES_GCM_TEST_VECTOR, fromHex, toHex } from "./aes-gcm-test-vector";
import { PageFileError } from "./page-cipher";
import type { CipherPrimitives } from "./ports";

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
  /** Gives the page files of the app with a page key derived from `key`. */
  pageFiles(key: string): PageFiles;
  /** Gives the bytes of a page file as they are on the disk. */
  pageFileOnDisk(name: string): Promise<Uint8Array>;
  /** The cipher functions that the page files use. */
  primitives: CipherPrimitives;
  /** The folders of the library: the database folder and the page folder. */
  libraryFolders: readonly string[];
  backup: Pick<BackupExclusion, "isExcluded">;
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
const PAGE_FILE = "storage-check";
// A second file with the same bytes. Its nonce must be different.
const SECOND_PAGE_FILE = "storage-check-2";
const PAGE_BYTES = 5 * 1024 * 1024;
// Version byte and nonce. The ciphertext starts after them.
const PAGE_HEADER_BYTES = 13;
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

// Bytes that look random. A simple generator is sufficient: the check does not need secret bytes.
function pageBytes(): Uint8Array {
  const words = new Uint32Array(PAGE_BYTES / 4);
  let state = 0x9e3779b9;
  for (let index = 0; index < words.length; index += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    words[index] = state >>> 0;
  }
  return new Uint8Array(words.buffer);
}

// True when the file has the plain bytes at the start or after the header. For random bytes,
// approximately 1 byte in 256 is equal by chance.
function hasPlainBytes(plain: Uint8Array, file: Uint8Array): boolean {
  return [0, PAGE_HEADER_BYTES].some((offset) => {
    let equal = 0;
    for (let index = 0; index < plain.length && offset + index < file.length; index += 1) {
      if (plain[index] === file[offset + index]) equal += 1;
    }
    return equal > plain.length / 100;
  });
}

// True when the primitives give the published ciphertext and tag, and open them to the plain bytes.
function passesTestVector(primitives: CipherPrimitives): boolean {
  const vector = AES_GCM_TEST_VECTOR;
  const [key, nonce, aad] = [fromHex(vector.key), fromHex(vector.nonce), fromHex(vector.aad)];
  const sealed = primitives.sealAesGcm(key, nonce, aad, fromHex(vector.plain));
  const opened = primitives.openAesGcm(
    key,
    nonce,
    aad,
    fromHex(vector.ciphertext),
    fromHex(vector.tag),
  );
  return (
    toHex(sealed.ciphertext) === vector.ciphertext &&
    toHex(sealed.tag) === vector.tag &&
    toHex(opened) === vector.plain
  );
}

async function measurePageFiles(
  deps: StorageCheckDeps,
  pages: PageFiles,
): Promise<Omit<StorageCheckItem, "label">> {
  const vectorPasses = passesTestVector(deps.primitives);
  const plain = pageBytes();

  const writeStart = deps.now();
  await pages.write(PAGE_FILE, plain);
  const writeMs = Math.round(deps.now() - writeStart);
  const readStart = deps.now();
  const read = await pages.read(PAGE_FILE);
  const readMs = Math.round(deps.now() - readStart);
  await pages.write(SECOND_PAGE_FILE, plain);

  const sameBytes =
    read.length === plain.length && read.every((byte, index) => byte === plain[index]);
  const onDisk = await deps.pageFileOnDisk(PAGE_FILE);
  const plainOnDisk = hasPlainBytes(plain, onDisk);
  const secondOnDisk = await deps.pageFileOnDisk(SECOND_PAGE_FILE);
  const sameNonce =
    toHex(onDisk.subarray(1, PAGE_HEADER_BYTES)) ===
    toHex(secondOnDisk.subarray(1, PAGE_HEADER_BYTES));
  const wrongKeyRefused = await deps
    .pageFiles(WRONG_KEY)
    .read(PAGE_FILE)
    .then(
      () => false,
      (error: unknown) => error instanceof PageFileError && error.reason === "not-authentic",
    );
  // The value names a problem only when it is present.
  const problems = [
    vectorPasses ? null : "test vector differs",
    sameBytes ? null : "read bytes differ",
    plainOnDisk ? "plain bytes on disk" : null,
    sameNonce ? "same nonce in 2 files" : null,
    wrongKeyRefused ? null : "wrong key not refused",
  ].filter((problem) => problem !== null);

  return {
    pass: problems.length === 0,
    value: [`5 MB written in ${writeMs} ms, read in ${readMs} ms`, ...problems].join(", "),
  };
}

async function checkPageFile(
  deps: StorageCheckDeps,
  key: string,
): Promise<Omit<StorageCheckItem, "label">> {
  const pages = deps.pageFiles(key);
  const names = [PAGE_FILE, SECOND_PAGE_FILE];
  let result: Omit<StorageCheckItem, "label">;
  try {
    // A page file is written one time. An earlier check that stopped can leave the files.
    await Promise.all(names.map((name) => pages.remove(name)));
    result = await measurePageFiles(deps, pages);
  } catch (error) {
    result = { pass: false, value: message(error) };
  }

  // A clean-up error does not replace the result. The next check removes the files again.
  const removed = await Promise.allSettled(names.map((name) => pages.remove(name)));
  const cleanUpErrors = removed.flatMap((outcome) =>
    outcome.status === "rejected" ? [`clean-up failed: ${message(outcome.reason)}`] : [],
  );
  return { ...result, value: [result.value, ...cleanUpErrors].join(", ") };
}

const BACKUP_ITEM = "Library folders are excluded from the iOS backup";

/** Reads back the backup setting of each library folder from the system. */
async function checkBackupExclusion(deps: StorageCheckDeps): Promise<StorageCheckItem> {
  try {
    const settings = await Promise.all(
      deps.libraryFolders.map(async (folder) => ({
        folder,
        excluded: await deps.backup.isExcluded(folder),
      })),
    );
    if (settings.every(({ excluded }) => excluded === "not-applicable")) {
      return {
        label: BACKUP_ITEM,
        pass: true,
        value: "Not on Android. The app config turns off the system backup of the app.",
      };
    }
    const notExcluded = settings.filter(({ excluded }) => excluded !== true);
    const count = `${settings.length - notExcluded.length} of ${settings.length} folders excluded`;
    return notExcluded.length === 0
      ? { label: BACKUP_ITEM, pass: true, value: count }
      : {
          label: BACKUP_ITEM,
          pass: false,
          value: `${count}. Not excluded: ${notExcluded.map(({ folder }) => folder).join(", ")}`,
        };
  } catch (error) {
    return { label: BACKUP_ITEM, pass: false, value: message(error) };
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Proves on the device that the encrypted storage works: SQLCipher, FTS5, search speed, the app
 * schema with the storage adapters, an encrypted page file, a wrong key, the file content and the
 * backup exclusion of the library folders.
 * The check uses its own database file and its own page file, and removes them at the end.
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
    return [
      { label: "Opens with the key", pass: false, value: message(error) },
      await checkBackupExclusion(deps),
    ];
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

  await check("Encrypts a 5 MB page file", () => checkPageFile(deps, key));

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

  items.push(await checkBackupExclusion(deps));
  return items;
}
