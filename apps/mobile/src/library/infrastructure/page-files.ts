import type { PageCipher, RandomBytes } from "@/security/application/ports";

import type { PageFiles, PageFileSizes } from "../application/ports";

/** The file operations of one folder. A name is a file name in the folder, with no path. */
export type PageFolder = PageFileSizes & {
  /** Writes a file. Makes the folder when it does not exist. Replaces a file with the name. */
  write(name: string, bytes: Uint8Array): Promise<void>;
  exists(name: string): Promise<boolean>;
  /** Renames a file. Fails when a file with the new name exists, and does not change that file. */
  move(from: string, to: string): Promise<void>;
  read(name: string): Promise<Uint8Array>;
  /** Removes a file. Does nothing when the file does not exist. */
  remove(name: string): Promise<void>;
  /** Gives the names in the folder. Gives an empty list when the folder does not exist. */
  list(): Promise<string[]>;
};

// 1 to 200 letters, digits, ".", "_" and "-", with a letter or a digit first. Thus a name has no
// path separator and cannot be "." or "..". The limit keeps the temporary name (22 characters
// more) in the 255-byte limit for a file name.
const VALID_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
const RANDOM_BYTES = 8;

function checkName(name: string) {
  if (!VALID_NAME.test(name) || name.includes("..")) {
    throw new Error(
      `The page file name "${name}" is not valid. Use 1 to 200 letters, digits, ".", "_" and "-", with no "..".`,
    );
  }
}

// A temporary name starts with "." and is never a valid name. The random part makes it different
// for each write, also for two writes of one name at the same time.
const temporaryName = (name: string, random: Uint8Array) =>
  `.${name}.${Array.from(random, (byte) => byte.toString(16).padStart(2, "0")).join("")}.tmp`;
const isTemporaryName = (name: string) => name.startsWith(".") && name.endsWith(".tmp");

/**
 * Page files that the cipher encrypts. A write goes to a new temporary file first and then moves
 * to its name. The move does not replace a file. Thus a write never changes a file that exists.
 */
export function createPageFiles(deps: {
  cipher: PageCipher;
  folder: PageFolder;
  randomBytes: RandomBytes;
}): PageFiles & PageFileSizes {
  const { cipher, folder, randomBytes } = deps;

  return {
    write: async (name, bytes) => {
      checkName(name);
      // This check gives a clear error before the encryption. The move also refuses the name, for
      // a file that another write makes after this check.
      if (await folder.exists(name)) {
        throw new Error(
          `The page file "${name}" exists. Write a new version of a page to a new name.`,
        );
      }
      const file = await cipher.encrypt(bytes);
      const temporary = temporaryName(name, await randomBytes(RANDOM_BYTES));
      try {
        await folder.write(temporary, file);
        await folder.move(temporary, name);
      } catch (error) {
        await folder.remove(temporary).catch(() => undefined);
        throw error;
      }
    },
    size: async (name) => {
      checkName(name);
      return folder.size(name);
    },
    read: async (name) => {
      checkName(name);
      return cipher.decrypt(await folder.read(name));
    },
    remove: async (name) => {
      checkName(name);
      await folder.remove(name);
    },
    removeTemporaryFiles: async () => {
      const temporary = (await folder.list()).filter(isTemporaryName);
      await Promise.all(temporary.map((name) => folder.remove(name)));
      return temporary.length;
    },
  };
}
