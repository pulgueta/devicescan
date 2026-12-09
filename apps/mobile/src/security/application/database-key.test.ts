import { describe, expect, test } from "bun:test";

import { getDatabaseKey } from "./database-key";
import type { KeyStore } from "./ports";

function memoryKeyStore(): KeyStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    get: async (name) => values.get(name) ?? null,
    set: async (name, value) => {
      values.set(name, value);
    },
  };
}

function countingRandomBytes() {
  const requests: number[] = [];
  const randomBytes = async (count: number) => {
    requests.push(count);
    return Uint8Array.from({ length: count }, (_, index) => index);
  };
  return { requests, randomBytes };
}

describe("getDatabaseKey", () => {
  test("makes a 256-bit key from random bytes on first use and keeps it", async () => {
    const keyStore = memoryKeyStore();
    const { requests, randomBytes } = countingRandomBytes();

    const key = await getDatabaseKey({ keyStore, randomBytes });

    expect(requests).toEqual([32]);
    expect(key).toBe("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f");
    expect([...keyStore.values.values()]).toEqual([key]);
  });

  test("gives the stored key and does not make a new one", async () => {
    const keyStore = memoryKeyStore();
    const { requests, randomBytes } = countingRandomBytes();

    const first = await getDatabaseKey({ keyStore, randomBytes });
    const second = await getDatabaseKey({ keyStore, randomBytes });

    expect(second).toBe(first);
    expect(requests).toEqual([32]);
  });

  test("makes one key when two callers ask at the same time on first use", async () => {
    const keyStore = memoryKeyStore();
    let made = 0;
    const randomBytes = async (count: number) => new Uint8Array(count).fill((made += 1));

    const [first, second] = await Promise.all([
      getDatabaseKey({ keyStore, randomBytes }),
      getDatabaseKey({ keyStore, randomBytes }),
    ]);

    expect(second).toBe(first);
    expect(made).toBe(1);
  });

  test("gives no key when the key store cannot keep it, and tries again on the next call", async () => {
    const keyStore = memoryKeyStore();
    const { randomBytes } = countingRandomBytes();
    let isLocked = true;
    const flaky: KeyStore = {
      get: (name) => keyStore.get(name),
      set: async (name, value) => {
        if (isLocked) throw new Error("The key store is locked.");
        await keyStore.set(name, value);
      },
    };

    const failure = await getDatabaseKey({ keyStore: flaky, randomBytes }).catch(
      (error: unknown) => error,
    );
    expect(failure).toEqual(new Error("The key store is locked."));

    isLocked = false;
    const key = await getDatabaseKey({ keyStore: flaky, randomBytes });
    expect([...keyStore.values.values()]).toEqual([key]);
  });
});
