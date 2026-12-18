// Removes the parts of the Android build that change with the build computer,
// so that two builds from the same source give the same APK content (F-Droid reproducible builds).
// This file is CommonJS: the Expo config loader compiles only app.config.ts, not the files that it imports.
const {
  AndroidConfig,
  withAppBuildGradle,
  withGradleProperties,
  withProjectBuildGradle,
} = require("expo/config-plugins");

const DEPENDENCIES_INFO = `    // Google Play reads this block. It is encrypted with a key of Google, so it is not reproducible.
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }
`;

// F-Droid needs a different versionCode for each APK of one version (fdroid/README.md). The
// release versionCode is base × 10 + n for a build with exactly one ABI (armeabi-v7a 1, x86 2,
// arm64-v8a 3, x86_64 4), and base × 10 for a build with more ABIs or with no ABI property.
// Expo supplies the base at prebuild. Gradle selects the ABI for each release build.
function releaseVersionCodes(config) {
  const multiple = AndroidConfig.Version.getVersionCode(config) * 10;
  return {
    multiple,
    single: {
      "armeabi-v7a": multiple + 1,
      x86: multiple + 2,
      "arm64-v8a": multiple + 3,
      x86_64: multiple + 4,
    },
  };
}

function withReleaseCodes(contents, config) {
  const { multiple, single } = releaseVersionCodes(config);
  const entries = Object.entries(single).map(([abi, code]) => `"${abi}": ${code}`);
  const block = `// with-reproducible-android: release codes
androidComponents {
    onVariants(selector().withBuildType("release")) { variant ->
        def abis = (project.findProperty("reactNativeArchitectures") ?: "").tokenize(",")
        def codes = [${entries.join(", ")}]
        def code = abis.size() == 1 ? codes[abis.first()] : ${multiple}
        if (code == null) throw new GradleException("Unknown release ABI: " + abis.first())
        variant.outputs.each { output ->
            output.versionCode.set(code)
        }
    }
}
// with-reproducible-android: end release codes`;
  const previous =
    /\/\/ with-reproducible-android: release codes[\s\S]*?\/\/ with-reproducible-android: end release codes/;
  return previous.test(contents) ? contents.replace(previous, block) : `${contents}\n${block}\n`;
}

const NATIVE_PATHS_MARKER = "// with-reproducible-android: native paths";

// The C and C++ compilers write absolute paths into the native libraries: __FILE__ in assertion
// messages, and the debug information that the GNU build ID is calculated from. The CMake folder
// names (.cxx/RelWithDebInfo/<hash>) also come from absolute paths. These flags replace the
// repository folder and the Gradle user home with relative names, so the build folder does not
// change the APK. The flags go to each Android module with C or C++ code.
const NATIVE_PATHS = `
${NATIVE_PATHS_MARKER}
def reproducibleRepositoryRoot = rootDir.toPath().resolve("../../..").normalize().toString()
def reproducibleGradleHome = gradle.gradleUserHomeDir.toPath().normalize().toString()
def reproducibleNativeFlags = [
  "-ffile-prefix-map=\${reproducibleRepositoryRoot}/=",
  "-ffile-prefix-map=\${reproducibleGradleHome}/=gradle-user-home/",
  "-fdebug-compilation-dir=.",
]
subprojects { project ->
  ["com.android.application", "com.android.library"].each { pluginId ->
    project.plugins.withId(pluginId) {
      project.androidComponents.finalizeDsl { android ->
        android.defaultConfig.externalNativeBuild.cmake.cFlags.addAll(reproducibleNativeFlags)
        android.defaultConfig.externalNativeBuild.cmake.cppFlags.addAll(reproducibleNativeFlags)
        if (project.name == "react-native-reanimated") {
          // Reanimated links its release library with ThinLTO. ThinLTO renames local symbols with a
          // hash of each module, and the module keeps the absolute source path. The symbol table is
          // stripped from the APK, but the GNU build ID is calculated before the strip.
          android.defaultConfig.externalNativeBuild.cmake.arguments.add(
            "-DCMAKE_SHARED_LINKER_FLAGS_RELWITHDEBINFO=-Wl,--build-id=none")
        }
      }
    }
  }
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

  config = withProjectBuildGradle(config, (gradle) => {
    const contents = gradle.modResults.contents;
    if (!contents.includes(NATIVE_PATHS_MARKER)) {
      // The block must come before the root plugins: they evaluate some modules, and after that
      // it is too late to change the DSL of these modules.
      const rootPlugin = /^apply plugin: "expo-root-project"$/m;
      if (!rootPlugin.test(contents)) {
        throw new Error(
          'with-reproducible-android: android/build.gradle has no `apply plugin: "expo-root-project"` line.',
        );
      }
      gradle.modResults.contents = contents.replace(rootPlugin, `${NATIVE_PATHS}\n$&`);
    }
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
    gradle.modResults.contents = withReleaseCodes(gradle.modResults.contents, gradle);
    return gradle;
  });
};

module.exports = withReproducibleAndroid;
module.exports.releaseVersionCodes = releaseVersionCodes;
