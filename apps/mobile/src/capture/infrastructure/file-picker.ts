import { requireNativeModule } from "expo";
import { Directory, Paths } from "expo-file-system";

import brand from "../../../../../brand.json";
import type { ImagePicker } from "../application/import-images";

// File.pickFileAsync(options) in Expo 58 reports all errors as a cancel.
// Call the same native method so that only a cancel closes the picker without a message.
type NativeFile = { uri: string };
type FileSystem = {
  pickFileAsync(options: {
    multipleFiles: boolean;
    mimeTypes: string[];
  }): Promise<NativeFile | NativeFile[]>;
};

async function pickFiles(multipleFiles: boolean) {
  try {
    const files = await requireNativeModule<FileSystem>("FileSystem").pickFileAsync({
      multipleFiles,
      mimeTypes: [
        "image/jpeg",
        "image/png",
        "image/heic",
        "image/heif",
        ...(multipleFiles ? ["application/pdf"] : []),
      ],
    });
    return Array.isArray(files) ? files : [files];
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
    if (code === "ERR_PICKER_CANCELLED" || code === "ERR_FILE_PICKING_CANCELLED") return [];
    throw error;
  }
}

/** On iOS the system puts copies in the app inbox. Android gives provider URIs. */
export async function clearFilePicker() {
  if (process.env.EXPO_OS !== "ios") return;
  const inbox = new Directory(
    Paths.document.parentDirectory,
    "tmp",
    `${brand.iosBundleIdentifier}-Inbox`,
  );
  if (inbox.exists) inbox.delete();
}

export function systemFilePicker({
  copyIn,
  newId,
}: {
  copyIn: (uri: string, name: string) => Promise<void>;
  newId: () => string;
}): ImagePicker {
  return {
    clear: clearFilePicker,
    pick: async (multiple) => {
      const files = await pickFiles(multiple);
      return files.map(({ uri }) => ({
        pickPhoto: async () => {
          const name = `${newId()}-photo`;
          try {
            await copyIn(uri, name);
          } catch (error) {
            throw new Error("Cannot open the file.", { cause: error });
          }
          return name;
        },
      }));
    },
  };
}
