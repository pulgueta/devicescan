import type { KeyStore, RandomBytes } from "./ports";

const KEY_NAME = "database-key";
const KEY_BYTES = 32;

type Deps = {
  keyStore: KeyStore;
  randomBytes: RandomBytes;
};

// One request for each key store. Two callers on first use must not make two different keys.
const requests = new WeakMap<KeyStore, Promise<string>>();

/** Gives the 256-bit database key as 64 hexadecimal characters. Makes the key on first use. */
export function getDatabaseKey(deps: Deps): Promise<string> {
  let request = requests.get(deps.keyStore);
  if (request === undefined) {
    request = readOrMakeKey(deps);
    requests.set(deps.keyStore, request);
    // A failed request must not stay, so that the next call tries again.
    request.catch(() => requests.delete(deps.keyStore));
  }

  return request;
}

async function readOrMakeKey(deps: Deps): Promise<string> {
  const stored = await deps.keyStore.get(KEY_NAME);
  if (stored !== null) return stored;

  const bytes = await deps.randomBytes(KEY_BYTES);
  const key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  await deps.keyStore.set(KEY_NAME, key);

  return key;
}
