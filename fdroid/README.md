# F-Droid

`com.pulgueta.devicescan.yml` is a draft of the F-Droid build metadata. It goes into a later merge request to [fdroiddata](https://gitlab.com/fdroid/fdroiddata) as `metadata/com.pulgueta.devicescan.yml`. The app build does not use this file.

## Release configuration

- `apps/mobile/package.json` sets `expo.autolinking.android.buildFromSource` to `[".*"]`. Gradle compiles each Expo module from source and does not use the prebuilt AAR files in `node_modules/*/local-maven-repo`. The F-Droid scanner removes these AAR files. The debug build uses the same setting, so each developer build and the F-Droid build compile the same code. Cost: a clean release build has 1,493 Gradle tasks in place of 1,035, and took 6 min 46 s in place of 5 min 58 s (+13 %, warm dependency cache). On this computer the APK is the same, byte for byte, with and without the setting.
- `apps/mobile/plugins/with-reproducible-android.js` sets `reactNativeDevServerIp=localhost` (without it, the React Native Gradle plugin writes the IP address of the build computer into the package) and turns off the dependency information block (Google Play reads it, and it is encrypted, so it is not reproducible).
- The release package links two prebuilt OpenSSL libraries from Maven Central: `io.github.ronickg:openssl:3.3.2-1` (through `expo-sqlite` with SQLCipher) and `io.github.ronickg:openssl-static:3.6.2-3` (through `react-native-quick-crypto` 1.1.10). The F-Droid inclusion policy permits free prebuilt libraries from Maven Central. If a reviewer asks, a source build of OpenSSL is an option.
- The camera library `react-native-vision-camera` 5.2.5 uses CameraX `1.7.0-rc02` from the Google Maven repository (AndroidX, Apache 2.0). The AAR of `androidx.camera:camera-core` contains two prebuilt libraries, `libimage_processing_util_jni.so` and `libsurface_util_jni.so`, for the 4 ABIs. These two libraries are part of AndroidX CameraX `camera-core` (Apache License 2.0, source in the AOSP `androidx` repository). Gradle downloads them in the prebuilt AAR from the Google Maven repository. The M0 T3 research (`odd/tasks/m0-foundations.md`) records that the F-Droid inclusion policy permits free prebuilt binaries from Google Maven, but the F-Droid review must confirm that it accepts this repository and these two prebuilt libraries. Gradle compiles `libVisionCamera.so` and `libNitroImage.so` from source. The app does not install the code scanner package of the library, which uses ML Kit.
- The release package does not contain the Expo development client. `expo-dev-launcher` and `expo-dev-menu` compile only an empty package class in a release build (`src/disableInRelease`). The Google Play Services and ML Kit libraries of the launcher are debug dependencies only.

## What is proved

Proved on 2026-12-09 on macOS on Apple silicon (arm64), Gradle 9.4.1, NDK 27.1.12297006, JDK 25 with the JDK 17 toolchain:

- Two release builds from a clean state (no `android` folder, no native `build` or `.cxx` folders, no Gradle build cache, no configuration cache) give the same APK file, byte for byte. Each package has the four default ABIs (`armeabi-v7a`, `arm64-v8a`, `x86`, `x86_64`), 1,335 entries and 137 MB. The Expo template signs the release package with the debug key. The signature is the same because the key and the content are the same.
- `bun run check:apk` finds 0 proprietary classes, libraries and model files in the release package. In a debug package it finds 3,648 (3,089 Google Play Services classes, 269 Data Transport, 203 ML Kit, 83 Firebase, `libbarhopper_v3.so` and 3 ML Kit model files), all from the development launcher.

Proved on 2026-12-11 in a Debian 13 container (linux/amd64), for the `arm64-v8a` ABI only, on the source before the camera work:

- Two clean release builds with a different path, user, host name, CPU count and time zone give the same APK file, byte for byte. This needs the compiler flags that `apps/mobile/plugins/with-reproducible-android.js` adds (path mapping for native code, and no build ID for the Reanimated library).
- A real `fdroid build` with this recipe succeeds. Its unsigned APK, with the signature of the developer build copied onto it, is byte-equal to the developer build.
- `bun run check:apk` finds 0 proprietary classes in the Linux package and in the F-Droid package. `fdroid lint` gives no error and `fdroid rewritemeta` makes no change.
- The scanner deletes a `build.gradle` file that names a local Maven repository when `scandelete: node_modules` is set. The four `scanignore` entries for `build.gradle` files prevent this.

Proved on 2026-12-18 on macOS on Apple silicon, for the `arm64-v8a` ABI, at commit `f34d385` (the M1 source, with compressed native libraries):

- Two clean release builds in different folders give the same APK file, byte for byte: 1,275 entries, 37,013,670 bytes, `versionCode` 13. `compare:apk` finds no difference.
- `bun run check:apk` finds 0 findings, with the permission check (`aapt2` from Build Tools 37.0.0). The APK has only `android.permission.CAMERA` and the `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` of the app. The debug manifest keeps INTERNET and ACCESS_NETWORK_STATE for the development launcher.
- The one-ABI APKs are 34.2 MB (`armeabi-v7a`, `versionCode` 11), 36.9 MB (`x86`, 12) and 37.0 MB (`x86_64`, 14). The APK with four ABIs is 83.0 MB (`versionCode` 10).

## What is not proved

- A pair of Linux builds with the four ABIs. A real F-Droid build makes the four ABIs.
- The source after the camera work (`react-native-vision-camera`, `react-native-nitro-image`, `react-native-vision-camera-worklets`, and the two prebuilt CameraX libraries). The recipe can need more `scanignore` entries. Do the two builds and `fdroid build` again at the release tag.
- That a macOS build is equal to a Linux build. NDK output is different on macOS and on Linux.
- The scanner gives one warning for `react-native-worklets/plugin-oxc/worklets-oxc-plugin.linux-x64.node` (a build tool that is not in the package). A reviewer can ask about it.
- The F-Droid policy names Node.js, not Bun. If F-Droid refuses Bun, the recipe needs an npm lock file.
- `commit: v0.1.0` is a placeholder. No release tag exists.

## One release APK for each ABI

In `apps/mobile/android`, run `./gradlew assembleRelease -PreactNativeArchitectures=<abi>` once for each ABI. Replace `<abi>` with one name from the list below. Copy `app/build/outputs/apk/release/app-release.apk` to a different file for each ABI before you start the next build.

The release `versionCode` is the base code from the Expo app config (default 1) times 10, plus the number for the ABI:

- `armeabi-v7a`: 1
- `x86`: 2
- `arm64-v8a`: 3
- `x86_64`: 4

For more than one ABI, the release `versionCode` is the base code times 10.

The APK keeps the native libraries compressed (`useLegacyPackaging: true` of `expo-build-properties` in `apps/mobile/app.config.ts`). Thus the `arm64-v8a` APK is 37.0 MB, not 70.6 MB (spec: 40 MB or less for each architecture). The phone extracts the libraries when it installs the app.

## Do the checks again

From the repository root:

```sh
# 1. Clean state.
rm -rf apps/mobile/android
find node_modules packages -maxdepth 6 \( -name .cxx -o -name build \) -type d -path '*/android/*' -prune -exec rm -rf {} +
rm -rf node_modules/@react-native/gradle-plugin/*/build

# 2. Release build.
cd apps/mobile
bun run x expo prebuild --platform android --clean
cd android
./gradlew assembleRelease --no-build-cache --no-configuration-cache
cp app/build/outputs/apk/release/app-release.apk /tmp/release-1.apk
cd ../../..

# 3. Do steps 1 and 2 again, and copy the APK to /tmp/release-2.apk.

# 4. The checks.
bun run check:apk /tmp/release-1.apk
bun run compare:apk /tmp/release-1.apk /tmp/release-2.apk
```

Set `ANDROID_HOME` or `ANDROID_SDK_ROOT` to the Android SDK folder. `check:apk` uses `aapt2 dump permissions` from the newest installed SDK Build Tools with `aapt2`. It permits only `android.permission.CAMERA` and the declaration and use of `<package>.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` for the package in the APK.

`check:apk` gives exit code 0 for no findings and 1 for an unexpected permission or a proprietary class, library or model file. It gives exit code 2 if you omit the APK argument or if the permission check cannot run, for example if `aapt2` is missing.

`compare:apk` compares the entry names and a SHA-256 of each uncompressed entry. It shows the JAR signature files (`META-INF/*.SF`, `*.RSA`, `MANIFEST.MF`) separately and gives exit code 1 when the content is different.
