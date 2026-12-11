// Removes three parts that react-native-vision-camera and CameraX add to the Android manifest and
// that the app does not use:
// - `<uses-feature android.hardware.microphone>` (react-native-vision-camera). The app records no
//   audio.
// - `<uses-library androidx.camera.extensions.impl>` (androidx.camera:camera-extensions). It loads
//   the closed library of the phone maker for the vendor modes (night, HDR, bokeh). The app uses no
//   vendor mode.
// - The `<queries>` intent `androidx.camera.extensions.action.VENDOR_ACTION` (same package).
// The `<uses-feature android.hardware.camera>` with `required="false"` stays: the app also works
// with no camera ("Import a photo").
// The merged manifest of the build applies `tools:node="remove"`.
//
// It also removes the ACCESS_NETWORK_STATE permission from the release package only. The
// permission comes from androidx.media3:media3-common, through the video part of CameraX. The app
// records no video and uses no network. The debug package must keep it: the Expo development
// launcher looks for the bundler on the network and stops at start without it. Thus the removal is
// in the manifest of the `release` build type, not in `android.blockedPermissions`.
// This file is CommonJS: the Expo config loader compiles only app.config.ts, not the files that it imports.
const fs = require("node:fs");
const path = require("node:path");
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

const TOOLS = "http://schemas.android.com/tools";
const MICROPHONE_FEATURE = "android.hardware.microphone";
const EXTENSIONS_LIBRARY = "androidx.camera.extensions.impl";
const VENDOR_ACTION = "androidx.camera.extensions.action.VENDOR_ACTION";

const NETWORK_STATE = "android.permission.ACCESS_NETWORK_STATE";
const RELEASE_MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="${TOOLS}">
  <uses-permission android:name="${NETWORK_STATE}" tools:node="remove" />
</manifest>
`;

const named = (name) => (item) => item.$?.["android:name"] === name;
const notNamed = (name) => (item) => item.$?.["android:name"] !== name;

/** @type {import("expo/config-plugins").ConfigPlugin} */
const withNoNetworkStateInRelease = (config) =>
  withDangerousMod(config, [
    "android",
    (mod) => {
      const folder = path.join(mod.modRequest.platformProjectRoot, "app", "src", "release");
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, "AndroidManifest.xml"), RELEASE_MANIFEST);
      return mod;
    },
  ]);

/** @type {import("expo/config-plugins").ConfigPlugin} */
const withNoCameraManifestExtras = (config) =>
  withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest.$["xmlns:tools"] = TOOLS;

    manifest["uses-feature"] = [
      ...(manifest["uses-feature"] ?? []).filter(notNamed(MICROPHONE_FEATURE)),
      { $: { "android:name": MICROPHONE_FEATURE, "tools:node": "remove" } },
    ];

    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    application["uses-library"] = [
      ...(application["uses-library"] ?? []).filter(notNamed(EXTENSIONS_LIBRARY)),
      { $: { "android:name": EXTENSIONS_LIBRARY, "tools:node": "remove" } },
    ];

    // The merger adds the library intents to the first `<queries>` element of the app. Thus the
    // removed intent must be in that element too, not in a second one.
    const isVendorIntent = (intent) => (intent.action ?? []).some(named(VENDOR_ACTION));
    if (manifest.queries.length === 0) manifest.queries.push({});
    const [first] = manifest.queries;
    first.intent = [
      ...(first.intent ?? []).filter((intent) => !isVendorIntent(intent)),
      { $: { "tools:node": "remove" }, action: [{ $: { "android:name": VENDOR_ACTION } }] },
    ];
    return mod;
  });

/** @type {import("expo/config-plugins").ConfigPlugin} */
const withNoCameraExtras = (config) =>
  withNoNetworkStateInRelease(withNoCameraManifestExtras(config));

module.exports = withNoCameraExtras;
