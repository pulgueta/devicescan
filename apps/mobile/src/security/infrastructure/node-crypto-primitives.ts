import type { CipherPrimitives } from "../application/ports";

const ALGORITHM = "aes-256-gcm";
const TAG_BYTES = 16;
const EMPTY = new Uint8Array();

type GcmCipher = {
  setAAD(data: Uint8Array): unknown;
  update(data: Uint8Array): Uint8Array;
  final(): Uint8Array;
  getAuthTag(): Uint8Array;
};

type GcmDecipher = {
  setAAD(data: Uint8Array): unknown;
  setAuthTag(tag: Uint8Array): unknown;
  update(data: Uint8Array): Uint8Array;
  /** Fails when the tag does not agree. */
  final(): Uint8Array;
};

/**
 * The functions of the `node:crypto` API that the adapter calls. `react-native-quick-crypto` has
 * the same functions. Thus the tests use `node:crypto` through this adapter.
 */
export type NodeCryptoApi = {
  createCipheriv(
    algorithm: typeof ALGORITHM,
    key: Uint8Array,
    iv: Uint8Array,
    options: { authTagLength: number },
  ): GcmCipher;
  createDecipheriv(
    algorithm: typeof ALGORITHM,
    key: Uint8Array,
    iv: Uint8Array,
    options: { authTagLength: number },
  ): GcmDecipher;
  hkdfSync(
    digest: "sha256",
    key: Uint8Array,
    salt: Uint8Array,
    info: string,
    keylen: number,
  ): ArrayBuffer | Uint8Array;
};

// The libraries give a `Buffer`, a subclass of `Uint8Array`. The file write of Expo on iOS stops
// the app when it gets a typed array of a kind that it does not know. This gives a plain
// `Uint8Array` on the same bytes; it does not copy them.
function plainBytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

// For GCM, `final()` gives no bytes. This keeps the bytes if a library gives some.
function join(head: Uint8Array, tail: Uint8Array): Uint8Array {
  if (tail.length === 0) return plainBytes(head);
  const all = new Uint8Array(head.length + tail.length);
  all.set(head);
  all.set(tail, head.length);
  return all;
}

/** AES-256-GCM and HKDF-SHA256 from a library with the `node:crypto` API. */
export function nodeCryptoPrimitives(crypto: NodeCryptoApi): CipherPrimitives {
  return {
    hkdfSha256: (secret, info, length) =>
      new Uint8Array(crypto.hkdfSync("sha256", secret, EMPTY, info, length)),
    sealAesGcm: (key, nonce, aad, plain) => {
      const cipher = crypto.createCipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
      cipher.setAAD(aad);
      const ciphertext = join(cipher.update(plain), cipher.final());
      return { ciphertext, tag: plainBytes(cipher.getAuthTag()) };
    },
    openAesGcm: (key, nonce, aad, ciphertext, tag) => {
      const decipher = crypto.createDecipheriv(ALGORITHM, key, nonce, {
        authTagLength: TAG_BYTES,
      });
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      return join(decipher.update(ciphertext), decipher.final());
    },
  };
}
