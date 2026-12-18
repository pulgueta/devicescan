import type { ExpoConfig } from "expo/config";

import brand from "../../brand.json";

// The text of the system prompt for the camera permission (iOS). The camera is the only permission
// that the app asks for.
const CAMERA_PURPOSE = `${brand.displayName} uses the camera to scan your documents. Photos stay on this phone.`;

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
    // The scan screen uses the camera (react-native-vision-camera). That package has no config plugin
    // and its library manifest declares no permission.
    permissions: ["android.permission.CAMERA"],
    // expo-image-picker declares these in its Android manifest. The system photo picker needs no
    // permission, and the app records no audio. This list applies to all builds, debug and release.
    // Do not add the network permissions here: the debug launcher needs ACCESS_NETWORK_STATE and
    // INTERNET. The plugin with-no-camera-extras removes these, SYSTEM_ALERT_WINDOW, VIBRATE,
    // USE_BIOMETRIC and USE_FINGERPRINT only from the release build.
    blockedPermissions: [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.RECORD_AUDIO",
    ],
  },
  plugins: [
    "expo-router",
    // Android 10. The iOS minimum is `ios.deploymentTarget`.
    // `useLegacyPackaging` compresses the native libraries in the APK (Q40): the arm64 release APK
    // is 37.0 MB, not 70.6 MB (spec: 40 MB or less per architecture). The phone extracts the
    // libraries when it installs the app, thus the app uses more storage on the phone.
    ["expo-build-properties", { android: { minSdkVersion: 29, useLegacyPackaging: true } }],
    ["expo-secure-store", { faceIDPermission: false }],
    // Listed with the permission options, so that prebuild does not apply the plugin with its
    // default text. `false` removes the iOS usage text and blocks the Android permission. The plugin
    // also writes `NSCameraUsageDescription`, thus it gets our camera text: with `false` it removes
    // the text that react-native-vision-camera needs, and with no value it can write its default
    // text. A text value does not add the Android CAMERA permission; `android.permissions` adds it.
    [
      "expo-image-picker",
      { photosPermission: false, cameraPermission: CAMERA_PURPOSE, microphonePermission: false },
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
    // Removes the microphone feature and the CameraX vendor extension entries.
    "./plugins/with-no-camera-extras.js",
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default config;
