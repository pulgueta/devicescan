// Removes two parts that expo-image-picker adds to the Android manifest and that the app does not
// use:
// - The service `com.google.android.gms.metadata.ModuleDependencies`. It asks Google Play services
//   to install the photo picker module on old Android versions. The app does not use Google Play
//   services.
// - The `<queries>` intents for the camera apps (IMAGE_CAPTURE, ACTION_VIDEO_CAPTURE). The app
//   does not open a camera app; it has its own camera (react-native-vision-camera).
// The merged manifest of the build applies `tools:node="remove"`.
// This file is CommonJS: the Expo config loader compiles only app.config.ts, not the files that it imports.
const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

const TOOLS = "http://schemas.android.com/tools";
const SERVICE = "com.google.android.gms.metadata.ModuleDependencies";
const CAMERA_ACTIONS = [
  "android.media.action.IMAGE_CAPTURE",
  "android.media.action.ACTION_VIDEO_CAPTURE",
];

/** @type {import("expo/config-plugins").ConfigPlugin} */
const withNoImagePickerExtras = (config) =>
  withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest.$["xmlns:tools"] = TOOLS;

    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    const services = (application.service ?? []).filter(
      (service) => service.$["android:name"] !== SERVICE,
    );
    services.push({ $: { "android:name": SERVICE, "tools:node": "remove" } });
    application.service = services;

    // The merger adds the library intents to the first `<queries>` element of the app. Thus the
    // removed intents must be in that element too, not in a second one.
    const isCameraIntent = (intent) =>
      (intent.action ?? []).some((action) => CAMERA_ACTIONS.includes(action.$["android:name"]));
    // The app template has a `<queries>` element. Without one, the plugin adds it.
    if (manifest.queries.length === 0) manifest.queries.push({});
    const [first] = manifest.queries;
    first.intent = [
      ...(first.intent ?? []).filter((intent) => !isCameraIntent(intent)),
      ...CAMERA_ACTIONS.map((action) => ({
        $: { "tools:node": "remove" },
        action: [{ $: { "android:name": action } }],
      })),
    ];
    return mod;
  });

module.exports = withNoImagePickerExtras;
