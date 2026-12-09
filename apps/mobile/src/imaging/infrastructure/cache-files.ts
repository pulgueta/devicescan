import { File, Paths } from "expo-file-system";

import type { TemporaryFiles } from "../application/ports";

const file = (name: string) => new File(Paths.cache, name);

/** Files in the cache folder of the app. */
export const cacheFiles: TemporaryFiles = {
  // Native code opens a plain path, not a file URI.
  path: (name) => decodeURI(file(name).uri.replace(/^file:\/\//, "")),
  uri: (name) => file(name).uri,
  remove: async (name) => {
    const target = file(name);
    if (target.exists) target.delete();
  },
};
