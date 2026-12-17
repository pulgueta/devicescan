import { Directory, File, FileMode, Paths } from "expo-file-system";

import type { WorkFiles } from "../application/ports";

const directory = () => new Directory(Paths.cache, "work");
const file = (name: string) => new File(directory(), name);

/**
 * The work folder of the pipeline: `work` in the cache folder of the app. It holds plain files only
 * while a job runs. Refer to `WorkFiles`.
 */
export const workFolder: WorkFiles & {
  header(name: string): Promise<Uint8Array>;
  /**
   * Writes a plain file (for example the decrypted original photo of a page, because the pipeline
   * reads a file). The clean-up at the app start also removes it.
   */
  write(name: string, bytes: Uint8Array): Promise<void>;
  /**
   * Move only a copy in the cache of the photo picker. Copy all other files.
   */
  moveIn(uri: string, name: string): Promise<void>;
  /** Copy a file from a provider. Never move or delete the source. */
  copyIn(uri: string, name: string): Promise<void>;
  /** As `moveIn`, for a file system path (for example a photo of the camera), not a file URI. */
  moveInPath(path: string, name: string): Promise<void>;
  /** Removes the work folder and all files in it. Call it at the app start, before a job starts. */
  empty(): Promise<void>;
} = {
  // Native code opens a plain path, not a file URI.
  path: (name) => decodeURI(file(name).uri.replace(/^file:\/\//, "")),
  header: async (name) => {
    const handle = file(name).open(FileMode.ReadOnly);
    try {
      return await handle.readBytes(1024);
    } finally {
      handle.close();
    }
  },
  read: (name) => file(name).bytes(),
  write: async (name, bytes) => {
    directory().create({ intermediates: true, idempotent: true });
    await file(name).write(bytes);
  },
  remove: async (name) => {
    const target = file(name);
    if (target.exists) target.delete();
  },
  copyIn: async (uri, name) => {
    directory().create({ intermediates: true, idempotent: true });
    const target = file(name);
    try {
      await new File(uri).copy(target);
    } catch (error) {
      // A provider can stop before the last byte.
      if (target.exists) target.delete();
      throw error;
    }
  },
  moveIn: async (uri, name) => {
    const source = new File(uri);
    const picker = new Directory(Paths.cache, "ImagePicker");
    if (source.parentDirectory.uri === picker.uri) await moveInto(source, name);
    else await workFolder.copyIn(uri, name);
  },
  // expo-file-system makes the file URI from the path and encodes the special characters.
  moveInPath: async (path, name) => moveInto(new File("file:///", path), name),
  empty: async () => {
    const folder = directory();
    if (folder.exists) folder.delete();
  },
};

async function moveInto(source: File, name: string) {
  try {
    directory().create({ intermediates: true, idempotent: true });
    // A move in the same volume is a rename, thus no second plain copy is made.
    source.moveSync(file(name));
  } catch (error) {
    // The source is a plain copy of a photo. It must not stay when the move fails.
    if (source.exists) source.delete();
    throw error;
  }
}

/**
 * The folder `ImagePicker` in the cache folder of the app. expo-image-picker writes a plain copy of
 * each picked photo there (iOS and Android), with its EXIF data. The app moves the copy into the
 * work folder, but a crash can leave a copy here.
 */
export const imagePickerFolder = {
  /** Removes the folder and all files in it. Call it at the app start, before a pick. */
  empty: async () => {
    const folder = new Directory(Paths.cache, "ImagePicker");
    if (folder.exists) folder.delete();
  },
};
