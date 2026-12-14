import { Directory, File } from "expo-file-system";
import { shareAsync } from "expo-sharing";

import type { FolderFiles, FolderPicker, ShareSheet } from "../application/ports";
import { freeFileName } from "../application/share-save";

const UTI = {
  "application/pdf": "com.adobe.pdf",
  "image/jpeg": "public.jpeg",
  "image/png": "public.png",
};

export const shareSheet: ShareSheet = {
  share: (path, mimeType) =>
    shareAsync(new File("file:///", path).uri, { mimeType, UTI: UTI[mimeType] }),
};

function codeOf(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error ? error.code : null;
}

export const folderPicker: FolderPicker = {
  async pick(initialUri) {
    try {
      return (await Directory.pickDirectoryAsync(initialUri ?? undefined)).uri;
    } catch (error) {
      const code = codeOf(error);
      if (code === "ERR_PICKER_CANCELLED" || code === "ERR_FILE_PICKING_CANCELLED") return null;
      throw error;
    }
  },
};

// Use the tree, not a file URI made from a name. Expo checks the name before it asks
// the provider to make the file. A move copies the bytes and gives the new document URI.
async function copyToTree(source: File, folder: Directory, name: string) {
  const taken = new Set<string>();
  let candidate = name;
  for (;;) {
    if (source.name !== candidate) source.rename(candidate);
    try {
      // oxlint-disable-next-line no-await-in-loop -- Try another name only after a conflict.
      await source.move(folder, { overwrite: false });
      // A path can show a number that the provider added. An opaque ID gives no name.
      const actual = source.name;
      return actual.endsWith(name.slice(name.lastIndexOf("."))) ? actual : candidate;
    } catch (error) {
      if (codeOf(error) !== "ERR_DESTINATION_ALREADY_EXISTS") throw error;
      taken.add(candidate);
      candidate = freeFileName(name, (value) => taken.has(value));
    }
  }
}

/** Keep the file references only for this save. A provider can use an ID instead of a path. */
export function folderFiles(): FolderFiles {
  const copies = new Map<string, { uri: string; file: File }>();
  return {
    async save(uri, path, name) {
      const folder = new Directory(uri);
      const source = new File("file:///", path);
      if (uri.startsWith("content://")) {
        const finalName = await copyToTree(source, folder, name);
        copies.set(finalName, { uri, file: source });
        return finalName;
      }
      const finalName = freeFileName(name, (value) => new File(folder, value).exists);
      const target = new File(folder, finalName);
      await source.copy(target, { overwrite: false });
      copies.set(finalName, { uri, file: target });
      return finalName;
    },
    async remove(uri, name) {
      const copy = copies.get(name);
      if (copy?.uri === uri && copy.file.exists) copy.file.delete();
    },
  };
}
