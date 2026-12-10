import type { CipherPrimitives, PageCipher, RandomBytes } from "./ports";

// File format, version 1: version byte | 12-byte nonce | ciphertext | 16-byte GCM tag.
// The version byte is the additional authenticated data (AAD).
const VERSION = 1;
const AAD = Uint8Array.of(VERSION);
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + NONCE_BYTES;
const KEY_BYTES = 32;
// Changing this text changes the key. Then the app cannot read the files that it wrote before.
const KEY_INFO = "page-files/v1";
const HEX_KEY = /^[0-9a-f]{64}$/;

export type PageFileFailure = "too-short" | "unknown-version" | "not-authentic";

/** A page file that the cipher cannot decrypt. `reason` tells why. */
export class PageFileError extends Error {
  readonly reason: PageFileFailure;

  constructor(reason: PageFileFailure, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PageFileError";
    this.reason = reason;
  }
}

/**
 * Derives the page-file key from the data key (64 hexadecimal characters) with HKDF-SHA256. The
 * data key also opens the database. Thus the page files get their own key and no key is used by
 * two algorithms.
 */
export function derivePageKey(primitives: CipherPrimitives, dataKey: string): Uint8Array {
  if (!HEX_KEY.test(dataKey)) throw new Error("The data key must be 64 hexadecimal characters.");
  const secret = Uint8Array.from({ length: KEY_BYTES }, (_, index) =>
    Number.parseInt(dataKey.slice(index * 2, index * 2 + 2), 16),
  );
  return primitives.hkdfSha256(secret, KEY_INFO, KEY_BYTES);
}

type Deps = {
  primitives: CipherPrimitives;
  randomBytes: RandomBytes;
  /** Gives the data key. `getDatabaseKey()` gives it and keeps it for later calls. */
  dataKey: () => Promise<string>;
};

/** Encrypts each page file with AES-256-GCM and a new random nonce. */
export function createPageCipher(deps: Deps): PageCipher {
  const pageKey = async () => derivePageKey(deps.primitives, await deps.dataKey());

  return {
    encrypt: async (plain) => {
      const key = await pageKey();
      const nonce = await deps.randomBytes(NONCE_BYTES);
      const { ciphertext, tag } = deps.primitives.sealAesGcm(key, nonce, AAD, plain);

      const file = new Uint8Array(HEADER_BYTES + ciphertext.length + tag.length);
      file[0] = VERSION;
      file.set(nonce, 1);
      file.set(ciphertext, HEADER_BYTES);
      file.set(tag, HEADER_BYTES + ciphertext.length);
      return file;
    },
    decrypt: async (file) => {
      if (file.length < HEADER_BYTES + TAG_BYTES) {
        throw new PageFileError("too-short", "The page file is too short.");
      }
      if (file[0] !== VERSION) {
        throw new PageFileError(
          "unknown-version",
          `The page file has an unknown version (${String(file[0])}).`,
        );
      }

      const key = await pageKey();
      // `subarray` gives views on the file. It does not copy the bytes.
      const nonce = file.subarray(1, HEADER_BYTES);
      const ciphertext = file.subarray(HEADER_BYTES, file.length - TAG_BYTES);
      const tag = file.subarray(file.length - TAG_BYTES);
      try {
        return deps.primitives.openAesGcm(key, nonce, AAD, ciphertext, tag);
      } catch (error) {
        throw new PageFileError(
          "not-authentic",
          "The page file cannot be decrypted. The key is wrong or the file changed.",
          { cause: error },
        );
      }
    },
  };
}
