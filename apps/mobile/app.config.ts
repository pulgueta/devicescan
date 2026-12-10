import type { ExpoConfig } from "expo/config";

import brand from "../../brand.json";

const config: ExpoConfig = {
  name: brand.displayName,
  slug: brand.slug,
  scheme: brand.scheme,
  version: "0.1.0",
  platforms: ["ios", "android"],
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  icon: "./assets/images/icon.png",
  ios: {
    bundleIdentifier: brand.iosBundleIdentifier,
    deploymentTarget: "17.0",
    icon: "./assets/expo.icon",
  },
  android: {
    package: brand.androidPackage,
    // The library does not go into a system backup. The backup file of the app moves a library.
    allowBackup: false,
    adaptiveIcon: {
      backgroundColor: "#E6F4FE",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    // expo-image-picker declares these in its Android manifest. The system photo picker needs no
    // permission, and the camera comes in a later task. The release manifest must not have them.
    blockedPermissions: [
      "android.permission.CAMERA",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.RECORD_AUDIO",
    ],
  },
  plugins: [
    "expo-router",
    // Android 10. The iOS minimum is `ios.deploymentTarget`.
    ["expo-build-properties", { android: { minSdkVersion: 29 } }],
    "expo-secure-store",
    // Listed with no permission text, so that prebuild does not apply the plugin with its default
    // text. `false` removes the iOS usage text and blocks the Android permission.
    [
      "expo-image-picker",
      { photosPermission: false, cameraPermission: false, microphonePermission: false },
    ],
    ["expo-sqlite", { useSQLCipher: true, enableFTS: true }],
    [
      "expo-splash-screen",
      {
        backgroundColor: "#f5fbf3",
        image: "./assets/images/splash-icon.png",
        imageWidth: 76,
        dark: { backgroundColor: "#0f1511" },
      },
    ],
    // The release build gives the same APK content on each computer (F-Droid). See fdroid/README.md.
    "./plugins/with-reproducible-android.js",
    // Removes a Google Play services entry and the camera app queries of expo-image-picker.
    "./plugins/with-no-image-picker-extras.js",
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default config;
