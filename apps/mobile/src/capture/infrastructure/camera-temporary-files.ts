import { Directory, File, Paths } from "expo-file-system";

/**
 * The temporary photo files of react-native-vision-camera (5.2.5). The camera writes each photo to a
 * plain file, with its EXIF data:
 * - iOS: `<UUID>.jpeg` in the `tmp` folder of the app (`FileManager.default.temporaryDirectory`,
 *   `ios/Extensions/URL+createTempURL.swift`).
 * - Android: `VisionCamera_<number>.jpg` in the cache folder of the app (`File.createTempFile` with
 *   no folder, `HybridPhotoOutput.kt`).
 * The camera adapter moves each photo into the work folder at once, but a crash can leave one here.
 */
const CAMERA_FILES = {
  // The `tmp` folder is next to `Documents` in the folder of the app. expo-file-system has no path
  // for it.
  ios: {
    folder: () => new Directory(Paths.document.parentDirectory, "tmp"),
    name: /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\.(?:jpeg|heic|dng)$/i,
  },
  android: {
    folder: () => Paths.cache,
    name: /^VisionCamera_\d+\.(?:jpg|heic|dng)$/,
  },
};

export const cameraTemporaryFiles = {
  /**
   * Removes the temporary photo files of the camera. The other files of the folder stay. Call it at
   * the app start, before the camera opens.
   */
  empty: async (platform: string | undefined) => {
    if (platform !== "ios" && platform !== "android") return;
    const { folder, name } = CAMERA_FILES[platform];
    const directory = folder();
    if (!directory.exists) return;
    for (const item of directory.list()) {
      if (item instanceof File && name.test(item.name)) item.delete();
    }
  },
};
