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

The parent asks one question at a time. An answer is recorded here and in the document that it changes. The owner answered Q1 to Q8 on 2026-12-09.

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

## Tasks

- [x] T1 Encrypted database proof. Done. Commits e893dda, a9c20e1, c08b52b. Route: delegated writer (2+ non-trivial files, native configuration). Test first for the key use case. Checks: root lint, format check, type check, tests; Expo Doctor; iOS and Android builds; the storage check passes on the two devices.
- [ ] T2 Nitro image pipeline spike. Route: delegated writer. Checks: root checks; C++ core tests; builds on the two systems; time for one full-resolution page on each device.
- [ ] T3 F-Droid build proof. Route: delegated writer. Checks: two clean release builds give the same APK content; a scan finds no Google Play Services class; draft metadata.
- [ ] T4 Test set (F41): format, measure, runner, and the FairScan photos with marked corners. Route: delegated writer. Test first for the measure. The FairScan files keep their licence (CC BY-NC-SA 4.0) in their own folder, with attribution, and never go into the app bundle.
- [x] T5 Apply the owner decisions. Done. Commit 6a2f8ad and the minimum OS commit. Scope: the year on a slip step (Q3), the line at the end of the slip (Q6), the minimum OS versions (Q8). Route: parent inline after T1 (small, understood changes). Test first for Q3 and Q6.
- [ ] T6 Gate check and report. Route: parent.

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

- Android links a prebuilt `libcrypto.so` from the Maven artifact `io.github.ronickg:openssl:3.3.2-1`. T3 must replace it with a build from source, or the F-Droid build fails.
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

## Next step

T2.
