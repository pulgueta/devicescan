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
  },
  plugins: [
    "expo-router",
    // Android 10. The iOS minimum is `ios.deploymentTarget`.
    ["expo-build-properties", { android: { minSdkVersion: 29 } }],
    "expo-secure-store",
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
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default config;
