/** A store for small secrets, for example the iOS Keychain or the Android Keystore. */
export type KeyStore = {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
};

/** Gives `count` bytes from a cryptographically secure random source. */
export type RandomBytes = (count: number) => Promise<Uint8Array>;
