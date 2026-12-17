import { Directory, File, Paths } from "expo-file-system";

import type { PageFolder } from "./page-files";

/** The `file://` URI of a folder in the document folder of the app. */
export function documentFolderUri(folderName: string): string {
  return new Directory(Paths.document, folderName).uri;
}

/**
 * A folder in the document folder of the app. The system does not delete these files to get
 * space, as it can do in the cache folder.
 */
export function documentFolder(folderName: string): PageFolder {
  const directory = () => new Directory(Paths.document, folderName);
  const file = (name: string) => new File(directory(), name);

  return {
    write: async (name, bytes) => {
      directory().create({ intermediates: true, idempotent: true });
      await file(name).write(bytes);
    },
    exists: async (name) => file(name).exists,
    size: async (name) => file(name).size,
    // In expo-file-system 58, a move without `overwrite` does not refuse a target reliably. On
    // Android, it checks the target and then calls `File.renameTo`, which replaces a target that
    // came after the check (`fsops/CopyMoveStrategy.kt`). The async move runs on a background
    // thread, so two moves can come between a check and a rename. Thus this adapter checks the
    // target and then calls `moveSync`. JavaScript has one thread and `moveSync` blocks it, so no
    // other move of the app can come between the check and the rename. A move in one folder is a
    // rename and is fast.
    move: async (from, to) => {
      const target = file(to);
      if (target.exists)
        throw new Error(`The file "${to}" exists. A move does not replace a file.`);
      file(from).moveSync(target);
    },
    read: (name) => file(name).bytes(),
    remove: async (name) => {
      const target = file(name);
      if (target.exists) target.delete();
    },
    list: async () => {
      const folder = directory();
      return folder.exists ? folder.list().map((entry) => entry.name) : [];
    },
  };
}
