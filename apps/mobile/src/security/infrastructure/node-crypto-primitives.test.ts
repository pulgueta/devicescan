import { describe, expect, test } from "bun:test";

import { AES_GCM_TEST_VECTOR, fromHex, toHex } from "@/security/application/aes-gcm-test-vector";
import { nodeCipherPrimitives } from "@/shared/test-support/node-cipher-primitives";

const vector = AES_GCM_TEST_VECTOR;
const key = fromHex(vector.key);
const nonce = fromHex(vector.nonce);

describe("nodeCryptoPrimitives", () => {
  test("gives the ciphertext and the tag of the published test vector", () => {
    const sealed = nodeCipherPrimitives.sealAesGcm(
      key,
      nonce,
      fromHex(vector.aad),
      fromHex(vector.plain),
    );

    expect(toHex(sealed.ciphertext)).toBe(vector.ciphertext);
    expect(toHex(sealed.tag)).toBe(vector.tag);
  });

  test("opens the published test vector", () => {
    const plain = nodeCipherPrimitives.openAesGcm(
      key,
      nonce,
      fromHex(vector.aad),
      fromHex(vector.ciphertext),
      fromHex(vector.tag),
    );

    expect(toHex(plain)).toBe(vector.plain);
  });

  test("refuses to open with additional authenticated data that is different", () => {
    const plain = Uint8Array.from([1, 2, 3]);
    const sealed = nodeCipherPrimitives.sealAesGcm(key, nonce, Uint8Array.of(1), plain);

    expect(() =>
      nodeCipherPrimitives.openAesGcm(key, nonce, Uint8Array.of(2), sealed.ciphertext, sealed.tag),
    ).toThrow();
    expect(
      nodeCipherPrimitives.openAesGcm(key, nonce, Uint8Array.of(1), sealed.ciphertext, sealed.tag),
    ).toEqual(plain);
  });

  // `node:crypto` and `react-native-quick-crypto` give a `Buffer`, a subclass of `Uint8Array`. The
  // file write of Expo on iOS stops the app when it gets a typed array of a kind that it does not
  // know.
  test("gives plain Uint8Array values, not a subclass such as Buffer", () => {
    const sealed = nodeCipherPrimitives.sealAesGcm(key, nonce, Uint8Array.of(1), Uint8Array.of(7));
    const plain = nodeCipherPrimitives.openAesGcm(
      key,
      nonce,
      Uint8Array.of(1),
      sealed.ciphertext,
      sealed.tag,
    );

    expect(sealed.ciphertext.constructor).toBe(Uint8Array);
    expect(sealed.tag.constructor).toBe(Uint8Array);
    expect(plain.constructor).toBe(Uint8Array);
    expect(plain).toEqual(Uint8Array.of(7));
  });
});
