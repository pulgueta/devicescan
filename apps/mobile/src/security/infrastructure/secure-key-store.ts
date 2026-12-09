import { getItemAsync, setItemAsync } from "expo-secure-store";

import type { KeyStore } from "../application/ports";

/** Keeps secrets in the iOS Keychain and in the Android Keystore. */
export const secureKeyStore: KeyStore = {
  get: (name) => getItemAsync(name),
  set: (name, value) => setItemAsync(name, value),
};
