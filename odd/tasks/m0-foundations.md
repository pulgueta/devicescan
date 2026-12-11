# m0-foundations

Locator: `odd/tasks/m0-foundations.md`. Engram mirror: `odd/m0-foundations/tasks`.

## Objective

Milestone M0 of the v1 spec: prove the risky parts before feature work starts.

## Problem and why

The spec puts four proofs before the features: an encrypted database with full-text search, a native image pipeline that is fast enough, an Android build that F-Droid can make, and a public test set for edge accuracy. If one of these fails, the plan must change before M1.

The spec gate for M0: the F-Droid build passes, and a page is ready in 1.5 s or less.

## Scope

In scope:

- Encrypted database proof: `expo-sqlite` with SQLCipher and FTS5 on the two systems, and the base that opens the database with a key from the system key store.
- Nitro image pipeline spike: one Nitro module with a shared C++ core that crops, corrects perspective and enhances one full-resolution photo. A time measurement on the two systems.
- F-Droid build proof: a release build of the Android app from source with no proprietary library, made two times with the same result, and draft F-Droid metadata.
- Test set (F41): the annotation format, the accuracy measure, the runner, and the first photos.

Not in scope: the features of M1 to M6, the storage schema (first task of M1, after the owner answers the event log questions), store releases.

## Constraints

- Owner decisions from the first round stay in force: MIT, Bun workspaces, Oxlint, Oxfmt, HeroUI Native, latest package versions, no telemetry, no cloud SDK, the styling rule, the layer rules.
- The F-Droid flavour has no proprietary library and no Google Play Services class.
- Push and pull requests are owner decisions.
- One writer at a time. The parent does the device checks with the T3 device tools.

## Decisions

| Decision | Result | Reason |
| --- | --- | --- |
| Delivery strategy | `exception-ok` | The owner pushes to `main` directly. No pull request flow is in use. The forecast is more than 400 changed lines. |
| Branch | `feat/m0-foundations` from `main` (0bbff4b) | Work-unit commits stay off the default branch until the owner merges. |
| Review switch | Off (global) | No native review runs. The parent does a spot check for each task. |

## Owner questions

The parent asks one question at a time. An answer is recorded here and in the document that it changes. The owner answered Q1 to Q11 on 2026-12-09.

| ID | Question | Blocks | Answer |
| --- | --- | --- | --- |
| Q1 | Does a failed export get an event, so that the slip can show it? | Storage schema (M1) | No. The export queue shows it. |
| Q2 | Does a second export to the same route add a second step? | Storage schema (M1) | Yes. One step for each send. |
| Q3 | Does the slip show the year when an event is not in the current year? | Slip text | Yes, only for a different year. |
| Q4 | Is a change of a document (crop, sign, added text) an event? | Storage schema (M1) | No. |
| Q5 | Does `documents.route_id` hold the last route only? | Storage schema (M1) | Yes. |
| Q6 | Does the line "No company server saw this scan." stay the same for each route kind? | Slip text | No. Not sent: "This scan did not leave this phone." Sent: "The app sent this scan only to the routes above." |
| Q7 | Where do the photos of the test set come from? | T4 | The FairScan dataset files go in the repository with their licence (CC BY-NC-SA 4.0). |
| Q8 | Minimum OS versions: the Expo SDK 58 minimums, or higher? | App configuration | iOS 17 and Android 10 (API 29). |
| Q11 | Where does the Linux x86_64 proof of the release build run? | T3 part 2 | In a local container now (OrbStack, Debian x86_64 under emulation). |
| Q10 | The FairScan photos have no labels. How do we get the five categories of the spec? | T4 | We label the 100 photos now by inspection. The owner examines the list afterwards. |
| Q9 | Does the library go into the system backups (iCloud, Google)? | Key store level, app configuration | No. The library stays out of system backups and the key stays on this phone. The app backup file (F14) is the one way to move a library. |

## Tasks

- [x] T1 Encrypted database proof. Done. Commits e893dda, a9c20e1, c08b52b. Route: delegated writer (2+ non-trivial files, native configuration). Test first for the key use case. Checks: root lint, format check, type check, tests; Expo Doctor; iOS and Android builds; the storage check passes on the two devices.
- [x] T2 Nitro image pipeline spike. Done. Commits 2284963, f128651, c54e3ae. Route: delegated writer. Checks: root checks; C++ core tests; builds on the two systems; time for one full-resolution page on each device.
- [x] T3 F-Droid build proof. Done 2026-12-11 (part 1 macOS, part 2 Linux; commits f6d426d, 3c534e4, 7bc780e for part 2). Route: delegated writer. Checks: two clean release builds give the same APK content; a scan finds no Google Play Services class; draft metadata.
- [x] T4 Test set (F41): format, measure, runner, and the FairScan photos with marked corners. Done. Commits ed7b190, 893fbba, 64a4c58. Route: delegated writer. Test first for the measure. The FairScan files keep their licence (CC BY-NC-SA 4.0) in their own folder, with attribution, and never go into the app bundle.
- [x] T5 Apply the owner decisions. Done. Commits 6a2f8ad and ed3a516. Scope: the year on a slip step (Q3), the line at the end of the slip (Q6), the minimum OS versions (Q8). Route: parent inline after T1 (small, understood changes). Test first for Q3 and Q6.
- [x] T6 Gate check and report. Done 2026-12-11. Route: parent. Result: the gate passes with the limits in the section "T6 Gate report".
- [x] T7 Apply Q9. Done. Commit dce0005. Scope: a key store level that keeps the key on this phone, and `android.allowBackup` off. The iOS library folder leaves the backup in M1, when the folder exists. Route: parent inline (small, understood changes).

## Acceptance criteria

- The app opens an encrypted database on iOS and Android. A wrong key does not open it. An FTS5 query on 1,000 documents returns in 200 ms or less.
- The image pipeline gives one processed full-resolution page in 1.5 s or less on the available devices. The report says which devices these are.
- Two clean Android release builds give the same result, and the build has no proprietary class.
- The accuracy runner gives one figure for the test set.
- Lint, format check, type check and tests pass from the root.

## Progress and evidence

### T1 Encrypted database proof (2026-12-09)

Route: delegated writer (Claude Opus 5.5; the Codex provider had no quota). Independent check: one read-only reviewer (Claude Opus 5.5), because the risk assessment was `high` (untracked files, not assessable). Parent: spot check and device check.

Answer to the spec question: `expo-sqlite` 58.0.18 with `useSQLCipher` and `enableFTS` gives SQLCipher 4.17.0 with FTS5 on iOS and Android. `op-sqlite` is not necessary.

| Check | iOS Simulator (iPhone 18 Pro, iOS 27.0) | Android Emulator (Pixel 10 Pro, Android 17.0) |
| --- | --- | --- |
| Opens with the key | Pass, SQLCipher 4.17.0 community | Pass, SQLCipher 4.17.0 community |
| Makes an FTS5 table | Pass | Pass |
| Finds 100 of 1,000 documents | Pass, 1 ms | Pass, 7 ms |
| Refuses a wrong key | Pass, "Error code 26: file is not a database" | Pass, same error |
| File is not plain SQLite | Pass | Pass |

These are the parent runs after the review corrections. The devices are a simulator and an emulator, not physical phones.

Review result: no blocking defect. Corrected: each open gets its own connection (a cached open connection ignores a new key); one key request for each key store (two callers could make two keys); the check screen shows a failed run; the file check needs 16 bytes; the wrong-key check passes only for the SQLite error; `expo-file-system` is declared. Not done: a unit test for `encrypted-database.ts` (its module mock can conflict with the mock in `composition-root.test.ts`; the device check covers the code).

Facts for later tasks:

- Android links a prebuilt `libcrypto.so` from the Maven artifact `io.github.ronickg:openssl:3.3.2-1`. The T3 research corrected the first conclusion: the artifact is on Maven Central, and the F-Droid policy permits it (see T3).
- `withExclusiveTransactionAsync()` opens a connection without the key. Do not use it with the encrypted database.
- `expo prebuild --clean` removes `android/local.properties`. An Android build from a shell needs `ANDROID_HOME`.
- Open for M1: the access level of the key in the system key store, and what a system backup does with the database.

### T5 Owner decisions (2026-12-09)

Route: parent inline. Test first for Q3 and Q6 (failing tests seen, then 67 pass).

- Q3: `formatDay` adds the year when it is not the current year. The use case gets the time from a `now` port.
- Q6: the use case gives `closingLine`. Device check: "The app sent this scan only to the routes above." for the electricity bill and "This scan did not leave this phone." for the passport, on the two devices.
- Q8: `ios.deploymentTarget` 17.0 and `android.minSdkVersion` 29. The two builds passed and the app starts on the two devices.

Not changed: the date in the Library list has no year. Q3 was about the slip only.

Root checks after T1 and T5: `bun run test` 67 pass, `bun run lint` no findings, `bun run typecheck` exit 0, `bun run format:check` pass. Expo Doctor 20/20.

### T2 Nitro image pipeline spike (2026-12-09)

Route: delegated writer (Claude Opus 5.5), then one read-only reviewer (Claude Opus 5.5; the risk assessment was `high`, not assessable), then one writer for the corrections. Parent: spot checks, builds and device checks.

Result: `packages/image-pipeline` is a Nitro Module (0.37.2) with a C++ core: decode JPEG, perspective correction, enhancement, encode JPEG (stb_image 2.34 and stb_image_write 1.19, source in the repository). The work runs off the JS thread. The development screen `devicescan://dev/pipeline-check` processes a generated 12-megapixel test photo 5 times.

| One page, 3181 × 2634 px | iOS Simulator (iPhone 18 Pro, iOS 27.0) | Android Emulator (Pixel 10 Pro, Android 17.0) |
| --- | --- | --- |
| Total, median | 190 ms | 258 ms |
| Total, maximum | 223 ms | 269 ms |
| Decode, median | 52 ms | 78 ms |
| Perspective, median | 62 ms | 81 ms |
| Enhance, median | 26 ms | 31 ms |
| Encode, median | 46 ms | 66 ms |
| Limit 1,500 ms | Pass | Pass |

These devices run on an Apple silicon computer. They are not mid-range phones, so these times do not prove the gate for a phone. The margin is large (about 6 times). The clock does not include edge detection, EXIF, or the wait for a thread.

The storage check (T1) passes again on the two devices with these builds: 5 of 5.

Review result: one blocking finding and five corrections, all corrected.

- The check measured C++ without optimization (iOS Debug `-O0`: 2,187 ms). The package now uses `-O2` in each configuration (`ImagePipeline.podspec`, `android/CMakeLists.txt`).
- Image size: the byte count uses 64 bits; an image or a page above 64 megapixels or below 1 pixel gives an error before memory is allocated.
- Corners in mirrored order give an error. The order is top-left, top-right, bottom-right, bottom-left.
- The Hybrid Object is made on first use, so a registration failure cannot stop the app at start.
- Screen text corrected.

Defect found on the device: the Android library `libImagePipeline.so` replaced `libimagepipeline.so` of Fresco in the package, because macOS ignores letter case. React Native could not load images. The library is now `libDeviceScanImagePipeline.so`.

Root checks after T2: `bun run test` 75 pass, `bun run test:native` all checks pass, `bun run lint` no findings, `bun run typecheck` exit 0, `bun run format:check` pass.

Open for M1 (not corrected in the spike):

- No EXIF orientation. The stb decoder is not hardened for hostile files.
- A thin grey line at the corrected edge. The enhancement makes large dark areas white.
- The output file is not written with a temporary name and a rename.
- The 64-megapixel limit refuses photos from 108-megapixel and 200-megapixel sensors at full size.
- `android/build.gradle` of the package uses `react-native:+` (Nitro template). T3 must check this for a reproducible build.

### T7 Backup decision Q9 (2026-12-09)

Route: parent inline.

- The key store writes the key with the level "after first unlock, this device only". iOS does not put the key in a backup or in iCloud Keychain. A job can read the key when the phone is locked after the first unlock. M3 (app lock) can make this level stricter.
- `android.allowBackup` is off. The package manifest shows `allowBackup=false`.
- Device check: after a reset of the simulator keychain, the app made a new key with the new level and the storage check passed 5 of 5 on iOS. The storage check passed 5 of 5 on Android with the new build.
- Open for M1: exclude the iOS library folder from the backup when the folder exists.

### T3 F-Droid build proof: research (2026-12-09)

Route: one read-only research task (Claude Opus 5.5) before the writer. Sources: the F-Droid Inclusion Policy and Reproducible Builds pages, `fdroidserver/scanner.py`, three Expo recipes in fdroiddata (`com.mmazzarolo.breathly`, `social.holos.app`, `tech.dongdongbh.mindwtr`), and this repository.

Facts:

- The policy permits free prebuilt binaries from Maven Central, Google Maven and JitPack, and names Hermes. Thus `io.github.ronickg:openssl` (Maven Central) and the React Native and Hermes libraries are permitted. A reviewer can still ask for a source build of OpenSSL.
- The scanner flags each binary in the source tree and in `node_modules`. The Expo recipes use `scandelete: node_modules`, `scanignore` for `hermesc` and for `expo-dev-launcher`, and `"autolinking":{"android":{"buildFromSource":[".*"]}}`, so that the build does not use the prebuilt Expo libraries.
- The debug package has Google classes (3,088 `com/google/android/gms`, 83 Firebase, 203 ML Kit, and `libbarhopper_v3.so`). They come only from `expo-dev-launcher`, which is a debug-only dependency. No release package exists yet; T3 must show 0 such classes in the release package.
- The React Native Gradle plugin writes the IP address of the build computer into each build type. A reproducible build must set `reactNativeDevServerIp=localhost`. Other known causes of differences: `baseline.prof`, the dependency information block, build paths, the count of processors.
- The React Native Gradle plugin replaces `react-native:+` with a fixed version. This is not a problem.
- No Expo app in F-Droid uses Bun, and none has the reproducible label.
- NDK output is different between macOS and Linux. Only a Linux x86_64 build (the F-Droid build server image) can prove an F-Droid reproducible build. This computer has an arm64 processor, so that build runs under emulation.

Decisions by the parent (technical, with the spec as the rule):

- The spec asks for a reproducible F-Droid build, so T3 keeps this target: step 1 on macOS (two clean release builds, compared entry by entry), step 2 in the Linux container.
- Keep the OpenSSL from Maven Central. A source build stays as an option if an F-Droid reviewer asks for it.
- `scanignore` for the development launcher, as in the Expo recipes.
- The draft recipe uses Bun from the official release file with a checksum. Risk: the policy names Node.js, not Bun. If F-Droid refuses Bun, the recipe needs an npm lock file.
- The app keeps the four default ABIs for now. The decision for one ABI or more comes with the first release (M6).

### T4 Test set F41 (2026-12-09)

Route: delegated writer (Claude Opus 5.5). Test first for the measure (10 failing tests seen, then pass). Parent: spot check, and a look at one photo with its corners.

- `packages/test-set` holds the format (`annotations.json`), the measure and the runner. The app does not depend on it, so the photos never go into the app.
- Measure: the intersection over union (IoU) of the detected and the marked quadrilateral, exact polygon mathematics. An absent detection or a detection that is not a convex quadrilateral gives 0. The figure for the set is the mean IoU as a percentage.
- Runner: `bun run accuracy` (since M1 T5 it runs the classic detector), with `--minimum <percent>`; for a predictions file use `bun run --cwd packages/test-set accuracy --predictions <file>`; (exit code 1 when the figure is lower; this is the release rule of the spec).
- Photos: 100 photos from the FairScan dataset v2.1 (`val` part), 27 MB, licence CC BY-NC-SA 4.0 with `LICENSE` and `ATTRIBUTION.md` in `photos/fairscan/`. This folder is not under the MIT licence of the repository.
- Fact that changed the plan: the dataset has its own marked quadrilaterals (`quads/*.txt`, examined by hand by its author) for 633 photos. The corners come from these files, not from the masks. The masks are a check only: photos with a mask IoU below 0.95 are left out (5 photos).
- Figure in M0: 39.5 % with the baseline detector (the full image frame). The real detector comes in M1.
- Root checks: `bun run test` 75 pass (app) and 22 pass (test set); lint, type check and format check pass.

Open:

- Labels (Q10, commit 09efd06, delegated writer, test first): a photo has one or more categories (`categories` list): the document type (plain, book, receipt) and each condition (shadow, low-light). Counts: plain 78, book 16, receipt 5, shadow 5, low-light 1, other 1. The labels are ours, made by inspection, in `packages/test-set/labels.json`; the import keeps them. Baseline for each category: plain 39.7 %, shadow 32.8 %, book 41.1 %, receipt 33.4 %, low-light 43.2 %, other 29.0 %.
- Weak categories: shadow 5, receipt 5, low-light 1. The owner examines the labels; 7 photo prints have the label plain (the owner can prefer other). More photos for the weak categories are necessary before the category figures mean much.
- Risk assessment of the T4 commits: `medium`, under the review budget. The writer's checks and the parent spot check are the verification. No separate reviewer.

### T3 F-Droid build proof, part 1: macOS (2026-12-09)

Route: delegated writer (Claude Opus 5.5). Test first for the class check (failing tests seen, then 14 pass). Parent: spot check of the two scripts on the two packages, and the release package on the Android Emulator.

- Commits 0cce10e, add4231, 77e1f99.
- Configuration: `expo.autolinking.android.buildFromSource` is `[".*"]` for each build (+13 % build time). The config plugin `apps/mobile/plugins/with-reproducible-android.js` sets `reactNativeDevServerIp=localhost` and turns off the dependency information block.
- Two release builds from a clean state gave the same file, byte for byte (SHA-256 `c01a44c7…`): 1,335 entries, 0 different, 137 MB, four ABIs, Gradle 9.4.1, NDK 27.1.12297006. Build time 10 min 22 s (first) and 6 min 46 s.
- `bun run check:apk`: 0 findings in the release package; 3,648 findings in the debug package (all from the development launcher). This script is the CI check of the spec.
- Each dependency of the release build is open source. `libcrypto.so` is the prebuilt OpenSSL from Maven Central.
- Device check: the release package starts on the Android Emulator and shows the Library. The development routes are closed.
- Draft metadata: `fdroid/com.pulgueta.devicescan.yml` with `fdroid/README.md` (what is proved and what is not). The Bun 1.4.4 checksum is verified against the official checksum file.

Not proved yet (part 2): a build on Linux x86_64, the F-Droid scanner, and `fdroid build` with the draft metadata. NDK output is different on macOS and Linux, so the macOS proof shows only that the build is deterministic on one computer.

Effect on development: `reactNativeDevServerIp=localhost` also applies to debug builds. A physical Android phone connects to Metro through `adb reverse` (which `expo run:android` sets up), or the developer types the address in the development client.

### T3 F-Droid build proof, part 2: Linux x86_64 (2026-12-09, not complete)

Route: delegated verification task on a clone of commit 09efd06, in a Debian 13 container (linux/amd64 under Rosetta in OrbStack). Result: no Linux package. The work stopped two times because free disk space on the Mac went below 6 GB (the build data, and macOS swap up to 13.7 GB on the same disk). The task removed its containers, images and volumes.

Proved:

- The F-Droid build server uses Debian trixie with JDK 21, and Gradle JVM download is off. The React Native Gradle plugin and `expo-modules-core` ask for a JDK 17 toolchain, so the recipe must install JDK 17.
- Expo autolinking runs `node` in the Gradle settings. The recipe must install Node.js (22.13 or later) in addition to Bun.
- The F-Droid tools run the source scan after `prebuild`, so `node_modules` and the generated `android` folder exist at scan time.
- `fdroid lint` refuses `cd dir && command` in a step, and `fdroid rewritemeta` removes all comments. The corrected draft (commit below) passes `fdroid lint` (only two false category messages from the temporary folder) and `rewritemeta` makes no change.
- Bun 1.4.4 linux-x64 runs under emulation; its SHA-256 in the draft is correct.

Not proved:

- That two Linux builds give the same package, and that a Linux package is equal to the macOS package.
- `check:apk` on a Linux package, the F-Droid scanner and `fdroid build`.
- The JDK 17 line (from Debian bookworm) and the Node.js line of the corrected draft in a real `fdroid build`.

Figures for the next attempt: one arm64-only build needs approximately 8 GB of disk at its peak; two builds one after the other need 10 to 12 GB free all the time, plus room for swap. The scripts and logs are in the session scratch folder `t3-linux/` (not durable).

Owner question Q17 (where the next attempt runs), answered 2026-12-09: on this Mac again. The owner freed disk space (65 GB free, measured).

### T3 F-Droid build proof, part 2: Linux x86_64, second attempt (2026-12-10 to 2026-12-11, done)

Route: delegated verification task (two runs; a server restart stopped the first), on a clone at commit 4c3eb31 plus two patches (clone commit 0136813), in a Debian 13 container (linux/amd64 under Rosetta in OrbStack). Parent: spot check of the package hashes and of the container list; the patches are applied to this repository as commits f6d426d, 3c534e4 and 7bc780e.

Proved (arm64-v8a only, clone commit 0136813):

- Two clean release builds with a different path, user, host name, CPU count and time zone give the same file, byte for byte (SHA-256 `3757d7b3e0bd48cc36969b7345d01de44a97603d423d08bf5eb722f724815a70`; 1,246 of 1,246 entries are the same).
- A real `fdroid build` (fdroidserver git 4fec67d, `--on-server`) succeeds with the corrected recipe. Its unsigned package has the same 1,246 entries. With the signature of the developer build copied onto it (apksigcopier 1.1.1), it is byte-equal to the developer build, and `apksigner` accepts it. This is the F-Droid check for a reproducible build.
- `check:apk` on the Linux package and on the F-Droid package: 0 findings (1,246 entries, 9,127 classes).
- The recipe lines for JDK 17 (17.0.19 from Debian bookworm), Node.js 24.18.0 and Bun 1.4.4 work in the real build. `fdroid lint` gives exit 0 and `fdroid rewritemeta` makes no change.

Causes of the differences and their corrections:

1. Absolute paths in native code (15 source-built libraries were different). Correction: `-ffile-prefix-map` for the repository folder and the Gradle home, and `-fdebug-compilation-dir=.`, in `apps/mobile/plugins/with-reproducible-android.js` (commit f6d426d).
2. The build ID of `libreanimated.so` (ThinLTO makes it depend on the path). Correction: `-Wl,--build-id=none` for `react-native-reanimated` only (commit 3c534e4).
3. The recipe line `scandelete: node_modules` made the F-Droid scanner delete four `build.gradle` files that name a local Maven repository, and the build failed. Correction: four exact `scanignore` entries in `fdroid/com.pulgueta.devicescan.yml` (commit 7bc780e).

Not proved:

- A pair of four-ABI builds on Linux (a real F-Droid build makes four ABIs; one pair needs 6 hours or more on this computer).
- The source of today. The proof used the source before the camera work. The commits of M1 T6 and T7 add native modules (`react-native-vision-camera`, `react-native-nitro-image`, `react-native-vision-camera-worklets`) and two prebuilt CameraX libraries. The recipe can need more `scanignore` entries for them. Do the pair and the `fdroid build` again at the release tag.
- A macOS package against a Linux package from the same source (the 16 prebuilt arm64 libraries are equal; the 15 source-built libraries and `classes.dex` are different, and the JavaScript bundle of the macOS package was from a different commit).
- The effect of a different toolchain image (the two builds used one image).

Points for an F-Droid submission: the scanner gives one warning for `react-native-worklets/plugin-oxc/worklets-oxc-plugin.linux-x64.node` (a build tool, not in the package); the tag `v0.1.0` in the recipe must point to a commit that contains the three corrections.

Clean-up: the task removed its containers, volumes, images and build cache records (only objects with the prefix `devicescan-t3-`). 14 unnamed volumes and 5 empty build cache records that it could not prove as its own stay. The packages, logs and scripts are in the session scratch folder `t3-linux/` (not durable).

### T6 Gate report (2026-12-11)

| Acceptance criterion | Result | Evidence and limits |
| --- | --- | --- |
| Encrypted database opens on iOS and Android; a wrong key does not open it; FTS5 on 1,000 documents in 200 ms or less | Pass | T1: 1 ms (iOS Simulator) and 7 ms (Android Emulator); the wrong key gives error code 26. Limit: no physical phone. |
| One processed full-resolution page in 1.5 s or less | Pass on the available devices | T2: median 190 ms (iOS Simulator, iPhone 18 Pro) and 258 ms (Android Emulator, Pixel 10 Pro) for 3181 x 2634 px. Limit: these are not mid-range phones, and the clock does not include edge detection. M1 T18 measures the complete page time. |
| Two clean Android release builds give the same result; no proprietary class | Pass, with limits | T3: byte-equal on macOS (four ABIs) and on Linux (arm64-v8a); the F-Droid server build is byte-equal after the signature copy; `check:apk` 0 findings. Limits: see "Not proved" in T3 part 2. |
| The accuracy runner gives one figure | Pass | T4: `bun run accuracy`. With the classic detector of M1 T5 the figure is 43.6 % (54 photos with no outline, 3 wrong). |
| Lint, format check, type check and tests pass from the root | Pass | Run again on 2026-12-11 at the M1 head. |

Open points that M0 gives to later milestones:

- Physical phones: no M0 figure comes from a physical phone.
- The release package asks for `INTERNET`, `SYSTEM_ALERT_WINDOW`, `VIBRATE`, `USE_BIOMETRIC` and `USE_FINGERPRINT` (and `CAMERA` from M1). Decide for each one if it stays (M1 T18). `check:apk` has no allow-list for permissions.
- The Linux proof and the `fdroid build` must run again at the release tag (four ABIs).

## Next step

M0 is complete. Work continues in `odd/tasks/m1-capture-to-pdf.md`.
