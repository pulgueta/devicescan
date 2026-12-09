# Architecture

## Layers of the system

1. System surfaces. The parts of iOS and Android that the user operates, for example the camera and the share sheet.
2. One TypeScript app. `apps/mobile` has the screens, the application logic and the domain rules for the two systems.
3. Native engines. The work that needs native code runs on the device.
4. Encrypted storage. Documents stay on the device in encrypted form.

No layer sends data to a server of this project.

## Feature modules

Each feature is a folder in `apps/mobile/src`.

| Module     | Responsibility                                               |
| ---------- | ------------------------------------------------------------ |
| `capture`  | Capture of pages with the camera.                            |
| `imaging`  | Image processing of pages.                                   |
| `library`  | Documents and the event log of each document.                |
| `ocr`      | Text recognition on the device.                              |
| `security` | Encryption and access control.                               |
| `export`   | Export presets and routes.                                   |
| `settings` | User preferences.                                            |
| `shared`   | Code that two or more features use. It has no feature logic. |

A folder exists only when it has code. Do not make empty folders. The modules that have code now are `capture`, `imaging`, `library`, `export`, `security` and `shared`. The native code of `imaging` is in the workspace package `packages/image-pipeline`. Refer to [Image pipeline](#image-pipeline).

## Folder rule

```
apps/mobile/src/
  app/                 Routes. Each file is a thin screen.
  <feature>/
    domain/            Types and rules. Plain TypeScript.
    application/       Use cases and ports.
    infrastructure/    Adapters for native modules and storage.
    ui/                Components and screen bodies.
  shared/ui/           Shared components and the theme.
  composition-root.ts  Connects the adapters to the use cases.
  global.css           The theme tokens.
```

A test file is adjacent to the code that it tests, with the name `<file>.test.ts`. `bun run test` runs all tests.

## Dependency rule

- `domain` imports only domain code. It does not import React, React Native, Expo, HeroUI Native or Uniwind.
- `application` imports `domain` and defines ports. It does not import React Native, Expo, HeroUI Native, Uniwind, `infrastructure` or `ui`.
- `infrastructure` implements the ports.
- `ui` gets data only from `composition-root.ts`. It imports view-model types from `application`.
- A route in `src/app` stays thin. It reads the route parameters and renders a screen from a feature.

Oxlint enforces the rules for `domain` and `application` with `no-restricted-imports`. Refer to `.oxlintrc.json`.

## Composition root

`apps/mobile/src/composition-root.ts` is the one place that selects the adapters. It exports one function for each use case that a screen needs. There is no dependency injection framework. At this time the adapters are in-memory sample data: `library/infrastructure/sample-library.ts` and `export/infrastructure/sample-routes.ts`. To connect real storage, write an adapter for each port and change only this file.

The composition root also supplies the local time offset of the device. Application code does not read the time zone, thus the tests give the same result in each time zone.

## Encrypted database

The app database is a SQLCipher database with FTS5. The `expo-sqlite` config plugin in `apps/mobile/app.config.ts` turns on the two options. `security/application/database-key.ts` gives the database key: 256 random bits that the app makes on first use and keeps in the iOS Keychain or the Android Keystore with `expo-secure-store`. `shared/infrastructure/encrypted-database.ts` opens a database with this key and fails with a clear error when the key is wrong.

The development screen `devicescan://dev/storage-check` proves the encryption, FTS5 and the search speed on a device. It writes its result to the Metro log in a line that starts with `STORAGE_CHECK`.

## Image pipeline

`packages/image-pipeline` is a Nitro Module (`react-native-nitro-modules` and its code generator `nitrogen`). It crops a page from a photo, corrects the perspective, makes the paper white and the text dark, and writes a JPEG file. The work runs on the Nitro thread pool, not on the JavaScript thread.

```
packages/image-pipeline/
  src/specs/image-pipeline.nitro.ts  The TypeScript interface. Nitrogen reads it.
  src/index.ts                       Makes the Hybrid Object `ImagePipeline`.
  cpp/core/                          The shared core. Plain C++ 20 with no platform dependency.
  cpp/vendor/stb/                    The JPEG decoder and encoder (stb, source only), with its licence.
  cpp/HybridImagePipeline.*          Connects the core to the Nitro interface.
  cpp/tests/core-tests.cpp           Host tests for the core.
  nitrogen/generated/                Code from nitrogen. It is in git. Do not edit it.
  ImagePipeline.podspec              iOS build: CocoaPods compiles cpp/ and the generated code.
  android/                           Android build: CMake compiles the same cpp/ files.
```

The iOS pod and the Android CMake project compile the same files in `cpp/`. Only the entry points are different: the generated Objective-C++ file on iOS, and `cpp-adapter.cpp` with `ImagePipelinePackage.kt` on Android.

After a change to the spec file, run `bun run specs` in `packages/image-pipeline` and commit the changed files in `nitrogen/generated`. The app build does not run nitrogen.

`bun run test:native` at the repository root builds the host tests with the C++ compiler of the system and runs them. `bun run test` does not run them.

In the app, `imaging/application/ports.ts` is the port and `imaging/infrastructure/nitro-image-pipeline.ts` is the adapter. The development screen `devicescan://dev/pipeline-check` writes a synthetic 12-megapixel photo, processes it 5 times, and shows the time of each stage against the 1.5 s limit. It writes its result to the Metro log in a line that starts with `PIPELINE_CHECK`.

## Test set

`packages/test-set` is the public set of document photos with marked corners (F41). It has 100 photos from the FairScan dataset, `annotations.json` with the corners of each page, and the check `bun run accuracy`. The check gives the mean intersection over union (IoU) of the detected and the marked quadrilaterals as a percentage. `--minimum <percent>` gives exit code 1 when the figure is lower than the figure of the last release.

The app does not depend on this package, thus Metro never bundles the photos. The photos and the annotations are under CC BY-NC-SA 4.0, not under the MIT licence. Refer to `packages/test-set/README.md`.

## Document event log

Each document has an append-only log of typed events: `captured`, `processed`, `encrypted` and `exported`. The types are in `library/domain/document-event.ts`. Only an `exported` event sends a document out of the phone.

The routing slip on the Document screen reads only this log. `library/domain/routing-slip.ts` sorts the events by time and makes one step for each event. `library/application/document-detail.ts` makes the text of each step.

The log is a proposal. It is not in the v1 spec. Refer to `docs/proposals/routing-slip-event-log.md` for the proposed tables and the open questions.

## Runtime limits

The app runs on Hermes. Hermes in React Native 0.88 does not have `Array.prototype.toSorted`. Use `.sort()` on a copy of the array. The Oxlint rule `unicorn/no-array-sort` is off for this reason.

## Styling rule

- Do not use `StyleSheet`.
- Do not use an inline `style` object. The only exception is a value that cannot be a class, for example dynamic geometry. Add an `oxlint-disable-next-line` comment that gives the reason.
- Use `className` with the HeroUI theme tokens and the Tailwind spacing and size scale. This applies to HeroUI Native components and to React Native layout primitives.
- Do not use raw palette classes such as `bg-green-600`.
- Do not use arbitrary colour values such as `bg-[#fff]`.
- Colours come only from the tokens in `apps/mobile/src/global.css`. `DESIGN.md` is the source of the values.
- A native navigation prop that needs a colour value gets it from the theme with `useThemeColor` or `useCSSVariable`.
- A system symbol gets its colour from a token with `ThemedSymbol` from `shared/ui` and `tintColorClassName="accent-<token>"`.
- Native Material 3 and iOS system components are permitted outside HeroUI Native, for example the tab bar and the Android FAB.

Oxlint enforces the first two rules. A review enforces the others.

## Navigation

Navigation uses the native components of each system: a native stack and native tabs from Expo Router. The Scan control is a separate button beside the tab bar on iOS and an extended FAB on Android.

## Identity

`brand.json` at the repository root holds the display name, the slug, the URL scheme, the iOS bundle identifier and the Android package. `apps/mobile/app.config.ts` reads it. No other file holds these values.
