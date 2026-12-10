/** A store for small secrets, for example the iOS Keychain or the Android Keystore. */
export type KeyStore = {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
};

/** Gives `count` bytes from a cryptographically secure random source. */
export type RandomBytes = (count: number) => Promise<Uint8Array>;

/**
 * AES-256-GCM and HKDF-SHA256 from a crypto library. A tag is 16 bytes. Each function fails when
 * the library fails.
 */
export type CipherPrimitives = {
  /** Derives `length` bytes from `secret` with HKDF-SHA256, an empty salt and the `info` text. */
  hkdfSha256(secret: Uint8Array, info: string, length: number): Uint8Array;
  /** Encrypts with AES-256-GCM and authenticates `aad` with the ciphertext. */
  sealAesGcm(
    key: Uint8Array,
    nonce: Uint8Array,
    aad: Uint8Array,
    plain: Uint8Array,
  ): { ciphertext: Uint8Array; tag: Uint8Array };
  /** Decrypts AES-256-GCM. Fails when the tag does not agree with the other values. */
  openAesGcm(
    key: Uint8Array,
    nonce: Uint8Array,
    aad: Uint8Array,
    ciphertext: Uint8Array,
    tag: Uint8Array,
  ): Uint8Array;
};

/** Encrypts and decrypts the content of one page file. */
export type PageCipher = {
  encrypt(plain: Uint8Array): Promise<Uint8Array>;
  /** Fails with a `PageFileError` when the file is not a valid page file for the key. */
  decrypt(file: Uint8Array): Promise<Uint8Array>;
};
