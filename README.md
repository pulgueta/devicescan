# devicescan

A free, open-source document scanner for iOS and Android.

- No ads, no tracking, no subscription, no telemetry.
- All processing occurs on the device.
- The repository name is `devicescan`. The store name is "DeviceScan: OSS Scanner". `brand.json` holds the store name, the display name and the app identifiers.

The project is at an early stage. The app shows three screens (Library, Scan, Document) with sample data. It does not capture, read, encrypt or send documents yet.

## Requirements

- Bun 1.4 or later.
- Node.js 22.13 or later. The Expo CLI runs on Node.js.
- iOS: Xcode 26.4 or later and CocoaPods.
- Android: the Android SDK (platform 37, NDK 27.1) and a JDK that Gradle 9 can use. Gradle gets the JDK 17 toolchain for the build. Set `ANDROID_HOME` to the SDK folder.

The app runs on iOS 17 or later and on Android 10 (API 29) or later.

## Commands

Run these commands from the repository root.

| Command                                        | Function                                           |
| ---------------------------------------------- | -------------------------------------------------- |
| `bun install`                                  | Installs the dependencies of all workspaces.       |
| `bun run lint`                                 | Examines the code with Oxlint.                     |
| `bun run format`                               | Formats the files with Oxfmt.                      |
| `bun run format:check`                         | Makes sure that the files have the correct format. |
| `bun run typecheck`                            | Examines the types with TypeScript.                |
| `bun run test`                                 | Runs the domain tests with `bun test`.             |
| `bun run accuracy`                             | Measures the edge accuracy on the test set.        |
| `bun run check:apk <file.apk>`                 | Fails on an extra permission or proprietary code.  |
| `bun run compare:apk <first.apk> <second.apk>` | Compares two APK files entry by entry.             |

Run these commands from `apps/mobile`.

| Command                            | Function                                                         |
| ---------------------------------- | ---------------------------------------------------------------- |
| `bun run start`                    | Starts Metro for the development build.                          |
| `bun run ios`                      | Builds the development build and starts it on an iOS Simulator.  |
| `bun run android`                  | Builds the development build and starts it on an Android device. |
| `bun run prebuild`                 | Makes the `ios` and `android` folders again.                     |
| `bun run doctor`                   | Runs Expo Doctor.                                                |
| `bun run x expo <command>`         | Runs an Expo CLI command with the telemetry switches.            |
| `bun run x expo install <package>` | Adds a package with the version that the Expo SDK specifies.     |

The app uses development builds. It does not run in Expo Go.

## Android release build

The release build compiles all Expo modules from source (`expo.autolinking.android.buildFromSource` in `apps/mobile/package.json`), as F-Droid requires. The debug build uses the same setting. The config plugin `apps/mobile/plugins/with-reproducible-android.js` removes the parts of the build that change with the build computer.

Make the release APK from `apps/mobile`:

```sh
bun run x expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease
```

The APK is `android/app/build/outputs/apk/release/app-release.apk`. The Expo template signs it with the debug key. Then run the two checks from the repository root:

```sh
bun run check:apk apps/mobile/android/app/build/outputs/apk/release/app-release.apk
bun run compare:apk <first.apk> <second.apk>
```

`check:apk` gives exit code 1 when it finds a permission other than CAMERA and the app's own `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, Google Play Services, Firebase, ML Kit, Play Core, Install Referrer or Data Transport classes, or ML Kit libraries and models. It reads the permissions with `aapt2` from the Android SDK (set `ANDROID_HOME`), and gives exit code 2 when it cannot do this check. `compare:apk` gives exit code 1 when the content of two builds is different. `fdroid/README.md` tells how to do the reproducible build proof.

## Repository layout

```
apps/
  mobile/    The Expo app for iOS and Android.
  web/       A placeholder for the website.
docs/        Proposals and screenshots.
fdroid/      The draft F-Droid metadata and the build proof.
scripts/     The APK checks (check:apk, compare:apk).
brand.json   The store name, the display name and the app identifiers.
PRIVACY.md   The privacy policy for the stores.
DESIGN.md    The design definition and the colour values.
ARCHITECTURE.md
```

`ios` and `android` in `apps/mobile` are generated folders. Git ignores them.

## Telemetry switches

The development tools have telemetry that is on by default. This repository sets it to off.

| Tool     | Switch                    | Location      |
| -------- | ------------------------- | ------------- |
| Expo CLI | `EXPO_NO_TELEMETRY=1`     | `.env`        |
| EAS CLI  | `DISABLE_EAS_ANALYTICS=1` | `.env`        |
| General  | `DO_NOT_TRACK=1`          | `.env`        |
| Bun      | `telemetry = false`       | `bunfig.toml` |

Bun loads `.env` only from the folder where you run a command. Thus each script in `apps/mobile` loads the root `.env` with `--env-file`. If you run `bunx expo` directly, the switches are not set. Use `bun run x expo` or set the variables in your shell.

The app itself has no analytics, no crash reporting and no cloud SDK.

## Decision: Bun workspaces without Turborepo

Decision: Bun workspaces manage the monorepo. Turborepo is not installed.

Reasons:

- Expo finds a Bun workspace from the `workspaces` field and configures Metro automatically.
- Bun runs a script in each workspace with `bun run --filter`. This is sufficient for two apps.
- Turborepo telemetry is on by default. Its documentation gives environment variables and a CLI command to disable it, but no key in `turbo.json`. A repository cannot set it to off for all users.
- A task cache gives a small benefit here. Metro makes the bundle when the app runs, Xcode and Gradle make the native builds, and Oxlint and Oxfmt complete in less than one second.
- EAS Build does not need Turborepo. You run the build from the app folder.

Sources:

- Expo monorepo guide: https://docs.expo.dev/guides/monorepos/
- Bun filter: https://bun.com/docs/pm/filter
- Turborepo telemetry: https://turborepo.dev/docs/telemetry
- EAS Build with monorepos: https://docs.expo.dev/build-reference/build-with-monorepos/

Examine this decision again if the repository gets many packages with slow build steps.

`bunfig.toml` sets `linker = "hoisted"`. With the isolated linker of Bun 1.4.4, Expo Doctor found two copies of `expo-constants`, `expo-linking` and `expo-font`.

## Versions

The versions that the Expo SDK specifies are more important than the `latest` tag on npm. For example, Expo SDK 58 uses TypeScript 6.0.x, not TypeScript 7. Use `bun run x expo install` to add or update a package of the app.

## Privacy policy and store listings

`PRIVACY.md` is the privacy policy. Use this URL in each store listing: https://github.com/pulgueta/devicescan/blob/main/PRIVACY.md

Use the same text for the store forms, and make sure that it is still true when you submit the app:

- App Store: "Data Not Collected".
- Google Play, Data safety: no data collected and no data shared.

These answers are true only while no SDK in the app sends data out of the phone. Check the dependencies again before each release.

## Licence

MIT. Refer to `LICENSE`.
