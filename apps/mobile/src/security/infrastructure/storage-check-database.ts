import { File, FileMode } from "expo-file-system";
import { defaultDatabaseDirectory, deleteDatabaseAsync } from "expo-sqlite";

import { openEncryptedDatabase } from "@/shared/infrastructure/encrypted-database";

import type { StorageCheckDeps } from "../application/storage-check";
import { checkSchema } from "./schema-check";

const NAME = "storage-check.db";

function databaseFile() {
  return new File(`file://${String(defaultDatabaseDirectory)}/${NAME}`);
}

/** The database file of the storage check. It is separate from the database of the app. */
export const storageCheckDatabase: Omit<
  StorageCheckDeps,
  "now" | "pageFiles" | "pageFileOnDisk" | "primitives" | "libraryFolders" | "backup"
> = {
  open: (key) => openEncryptedDatabase(NAME, key),
  fileHeader: async () => {
    const handle = databaseFile().open(FileMode.ReadOnly);
    try {
      return await handle.readBytes(16);
    } finally {
      handle.close();
    }
  },
  remove: async () => {
    if (databaseFile().exists) await deleteDatabaseAsync(NAME);
  },
  checkSchema,
};
