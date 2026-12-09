// Removes the parts of the Android build that change with the build computer,
// so that two builds from the same source give the same APK content (F-Droid reproducible builds).
// This file is CommonJS: the Expo config loader compiles only app.config.ts, not the files that it imports.
const { withAppBuildGradle, withGradleProperties } = require("expo/config-plugins");

const DEPENDENCIES_INFO = `    // Google Play reads this block. It is encrypted with a key of Google, so it is not reproducible.
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }
`;

/** @type {import("expo/config-plugins").ConfigPlugin} */
const withReproducibleAndroid = (config) => {
  // Without this property, the React Native Gradle plugin writes the IP address of the build
  // computer into BuildConfig and into a resource.
  config = withGradleProperties(config, (gradle) => {
    gradle.modResults = gradle.modResults.filter(
      (item) => item.type !== "property" || item.key !== "reactNativeDevServerIp",
    );
    gradle.modResults.push({ type: "property", key: "reactNativeDevServerIp", value: "localhost" });
    return gradle;
  });

  return withAppBuildGradle(config, (gradle) => {
    const contents = gradle.modResults.contents;
    if (!contents.includes("dependenciesInfo {")) {
      if (!/^android \{\n/m.test(contents)) {
        throw new Error(
          "with-reproducible-android: android/app/build.gradle has no `android {` block.",
        );
      }
      gradle.modResults.contents = contents.replace(
        /^android \{\n/m,
        `android {\n${DEPENDENCIES_INFO}`,
      );
    }
    return gradle;
  });
};

module.exports = withReproducibleAndroid;
