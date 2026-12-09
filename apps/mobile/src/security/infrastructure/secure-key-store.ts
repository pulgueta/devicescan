import { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY, getItemAsync, setItemAsync } from "expo-secure-store";

import type { KeyStore } from "../application/ports";

/**
 * Keeps secrets in the iOS Keychain and in the Android Keystore.
 *
 * A secret stays on this phone: iOS does not put it in a backup or in iCloud Keychain. The app can
 * read it after the first unlock, so that a job can continue when the phone is locked.
 */
export const secureKeyStore: KeyStore = {
  get: (name) => getItemAsync(name),
  set: (name, value) =>
    setItemAsync(name, value, { keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }),
};
