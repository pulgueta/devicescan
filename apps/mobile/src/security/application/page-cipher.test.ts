import { describe, expect, test } from "bun:test";

import {
  nodeCipherPrimitives,
  nodeRandomBytes,
} from "@/shared/test-support/node-cipher-primitives";

import { PageFileError, createPageCipher, derivePageKey } from "./page-cipher";

const DATA_KEY = "ab".repeat(32);
const OTHER_KEY = "cd".repeat(32);
// Version byte, 12-byte nonce, 16-byte tag.
const OVERHEAD = 1 + 12 + 16;

function cipher(dataKey = DATA_KEY) {
  return createPageCipher({
    primitives: nodeCipherPrimitives,
    randomBytes: nodeRandomBytes,
    dataKey: async () => dataKey,
  });
}

const plain = Uint8Array.from({ length: 1000 }, (_, index) => (index * 7) % 256);

const message = (promise: Promise<unknown>) => promise.then(() => "decrypted", String);

async function reason(promise: Promise<unknown>) {
  try {
    await promise;
    return "decrypted";
  } catch (error) {
    return error instanceof PageFileError ? error.reason : String(error);
  }
}

describe("createPageCipher", () => {
  test("decrypts a file to the bytes that it encrypted", async () => {
    const file = await cipher().encrypt(plain);

    expect(file.length).toBe(plain.length + OVERHEAD);
    expect(file[0]).toBe(1);
    expect(await cipher().decrypt(file)).toEqual(plain);
  });

  test("gives a different file and nonce for each encryption of the same bytes", async () => {
    const first = await cipher().encrypt(plain);
    const second = await cipher().encrypt(plain);

    expect(first.subarray(1, 13)).not.toEqual(second.subarray(1, 13));
    expect(first).not.toEqual(second);
  });

  test("does not put the plain bytes in the file", async () => {
    const file = await cipher().encrypt(plain);

    expect(file.subarray(13, 13 + plain.length)).not.toEqual(plain);
  });

  test("refuses a file that was encrypted with a different key", async () => {
    const file = await cipher(OTHER_KEY).encrypt(plain);

    expect(await reason(cipher().decrypt(file))).toBe("not-authentic");
  });

  test.each([
    ["the nonce", 1],
    ["the ciphertext", 13 + 500],
    ["the tag", 13 + 1000 + 15],
  ])("refuses a file with one changed byte in %s", async (_, position) => {
    const file = await cipher().encrypt(plain);
    file[position] = (file[position] ?? 0) ^ 0x01;

    expect(await reason(cipher().decrypt(file))).toBe("not-authentic");
  });

  test("refuses a file that is too short", async () => {
    const file = await cipher().encrypt(new Uint8Array());

    expect(await reason(cipher().decrypt(file))).toBe("decrypted");
    expect(await reason(cipher().decrypt(file.subarray(0, OVERHEAD - 1)))).toBe("too-short");
    expect(await reason(cipher().decrypt(new Uint8Array()))).toBe("too-short");
  });

  test("refuses a file with an unknown version byte", async () => {
    const file = await cipher().encrypt(plain);
    file[0] = 2;

    expect(await reason(cipher().decrypt(file))).toBe("unknown-version");
  });

  test("gives a clear error message", async () => {
    const file = await cipher(OTHER_KEY).encrypt(plain);
    file[0] = 7;

    expect(await message(cipher().decrypt(file))).toBe(
      "PageFileError: The page file has an unknown version (7).",
    );
    expect(await message(cipher().decrypt(new Uint8Array(3)))).toBe(
      "PageFileError: The page file is too short.",
    );
    file[0] = 1;
    expect(await message(cipher().decrypt(file))).toBe(
      "PageFileError: The page file cannot be decrypted. The key is wrong or the file changed.",
    );
  });
});

describe("derivePageKey", () => {
  test("gives a stable 256-bit key that is not the data key", () => {
    const key = derivePageKey(nodeCipherPrimitives, DATA_KEY);
    const hex = Array.from(key, (byte) => byte.toString(16).padStart(2, "0")).join("");

    expect(key.length).toBe(32);
    expect(hex).not.toBe(DATA_KEY);
    // HKDF-SHA256 with an empty salt and the info "page-files/v1" (RFC 5869). A change of this
    // value makes the files that the app wrote before unreadable.
    expect(hex).toBe("7d2eb1f4b98400276bbe98905946edec58b675f7ac1595e8a75a43dde0a432f4");
    expect(derivePageKey(nodeCipherPrimitives, DATA_KEY)).toEqual(key);
    expect(derivePageKey(nodeCipherPrimitives, OTHER_KEY)).not.toEqual(key);
  });

  test("refuses a data key that is not 64 hexadecimal characters", () => {
    expect(() => derivePageKey(nodeCipherPrimitives, "ab")).toThrow(
      "The data key must be 64 hexadecimal characters.",
    );
  });
});
