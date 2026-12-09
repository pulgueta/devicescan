# scanner-foundation

Locator: `odd/tasks/scanner-foundation.md`. Engram mirror: `odd/scanner-foundation/tasks`.

## Objective

First round of development: the monorepo, the tooling, a mobile base that runs on the iOS Simulator and the Android Emulator, and the three mockup screens (Library, Scan, Document) with sample data.

## Problem and why

The v1 spec (Claude Docs artifact "Open-source document scanner: v1 spec") defines 34 P0 features and 7 milestones. No code exists. The risky parts (Expo SDK 58 with HeroUI Native, native navigation on the two systems, Bun workspaces) must be proven before feature work.

## Scope

In scope: repository root, MIT licence, lint, format, type check, tests, `apps/mobile` base, feature-module architecture, routing-slip event log (domain and data model proposal), three screens with sample data, `apps/web` placeholder.

Not in scope: marketing website, real capture, OCR, encryption, export, native modules, F-Droid build proof (M0, next round).

## Constraints

- Owner decisions: MIT, Bun, Oxlint, Oxfmt, HeroUI (HeroUI Native on mobile), latest package versions, no telemetry, no analytics, no crash reporting, no cloud SDK.
- No `StyleSheet`, no native CSS, no bare Uniwind. Styling goes through HeroUI components and the HeroUI theme tokens.
- Domain code does not import UI, React, React Native, Expo or native modules. Native and storage code sits behind ports.
- UI copy: English, ASD-STE100.
- No push, no remote, no pull request.
- Product name `scanner` is a placeholder. Display name, bundle identifier, Android package and URL scheme live in one config location.

## Decisions (2026-12-08)

| Decision | Result | Reason |
| --- | --- | --- |
| Monorepo tool | Bun workspaces alone, no Turborepo | Expo configures Metro for Bun workspaces by itself; Bun has `--filter`; Turborepo telemetry has no repo-level switch; a task cache gives little for 2 apps |
| Expo SDK | 58 (`expo` 58.1.2, React Native 0.88.1, React 19.3.0) | Latest stable. `expo install --check` expects React Native 0.88.1 |
| Bun linker | `linker = "hoisted"` | The isolated linker gave duplicate Expo packages in Expo Doctor |
| TypeScript | `~6.0.3` (SDK 58 pin), not 7.0.2 | No evidence that Expo supports TypeScript 7 |
| Domain tests | `bun test` | Zero dependencies; Jest with `jest-expo` comes with component tests |
| Styling rule | `className` with HeroUI theme tokens on HeroUI components and on React Native layout primitives | HeroUI Native has no layout primitive; its docs use this method |
| Android JDK | Gradle runs on JDK 25 and uses the JDK 17 toolchain in `~/.gradle/jdks` | React Native 0.88 Gradle plugin requests toolchain 17 |
| Delivery strategy | `exception-ok`: no pull request in this round | Owner instruction: no remote, no pull request |

## Tasks

- [x] T1 Repository root and tooling. Route: delegated writer (2+ non-trivial files). Checks: `bun run lint`, `bun run format:check`, `bun run typecheck`, `bun run test` from the root. Done. Commits c4a5b34, c12592c, a25260c, 4a50f01, 7c60c78.
- [x] T2 Mobile base: Expo SDK 58 app, identity in one config, HeroUI Native provider and theme (light, dark, per platform), native tabs and native stack, placeholder routes. Route: delegated writer. Checks: `expo-doctor`, iOS simulator build, Android debug build. Done. Commit 2d37d48.
- [x] T3 Device check of the base on the iOS Simulator and the Android Emulator. Route: parent with device tools. Done. The base started on the iPhone 18 Pro simulator (iOS 27.0) and the Pixel 10 Pro emulator (Android 17.0).
- [x] T4 Domain and application layers: documents, routes, document event log, routing slip. Test first with `bun test`. Route: delegated writer. Done. Commits cba106f, 09c594d, 47f8bc9, fff1f45.
- [x] T5 Screens: Library, Scan, Document, and the routing slip component. Route: delegated writer. Done. Commits e8785d7, 62a275c, 7b247ad.
- [x] T6 Device check of the three screens on the two systems, comparison with the mockup definition, corrections. Route: parent with device tools; corrections inline or delegated. Done. Refer to "T6: parent check".
- [x] T7 Final report: decision with sources, layout, versions, verification results, screenshots, risks, next step. Done. The report is the last message of the session.

## Acceptance criteria

- One command each from the root for lint, format check, type check and tests. All pass.
- The app starts on the iOS Simulator and the Android Emulator and shows the three screens with the sample documents.
- The routing slip renders from the document event log, not from fixed text.
- Light and dark themes work.
- A rename of the product is one edit.

## Progress and evidence

(Updated after each task.)

### T1 and T2: writer report (2026-12-08)

State: the work is written and the checks below passed. Nothing is committed. The parent has not accepted the tasks, thus the checkboxes stay open.

T1 work:

- Root: `package.json` (workspaces `apps/*` and `packages/*`, no `packages` folder, no `name` field), `bunfig.toml`, `.env`, `.oxlintrc.json`, `.oxfmtrc.json`, `.gitignore`, `.gitattributes`, `.editorconfig`, `README.md`, `ARCHITECTURE.md`, `bun.lock`.
- `apps/web`: a `package.json` and a three-line `README.md`.
- Oxlint: categories `correctness`, `suspicious` and `perf` are errors, type-aware rules are on. Layer rules use `no-restricted-imports` in `overrides` for `apps/mobile/src/*/domain/**` and `apps/mobile/src/*/application/**`. Temporary files proved that the rules catch each prohibited import. The files are deleted.
- Styling rules in Oxlint: `StyleSheet` import from `react-native` is an error, and the `style` property is an error (`react/forbid-component-props`).
- No root `tsconfig.json` and no `tsconfig.base.json`: only one workspace has TypeScript code.

T2 work:

- `apps/mobile`: Expo SDK 58 app with Expo Router, `expo-dev-client`, HeroUI Native, Uniwind and Tailwind CSS 4.
- Identity: `brand.json` at the root. `apps/mobile/app.config.ts` reads it.
- Theme: `apps/mobile/src/global.css`. Android uses the Material 3 roles from `DESIGN.md`. iOS uses the tint and the system colour values. Each has light and dark values. The slip tokens are `slip-paper`, `slip-ink`, `slip-ink-secondary`, `marker` and `on-marker`.
- Navigation: root native stack, native tabs (Library, Routes, Settings), Scan as a full-screen modal route. iOS has a separate Scan button (`role="search"`). Android has an extended FAB from `@expo/ui/jetpack-compose` on the Library tab.
- Screens: placeholder screens with honest copy. One sample link opens the Document route.

Observed checks (last run from a clean `node_modules` state):

| Command | Result |
| --- | --- |
| `bun install --frozen-lockfile` | Exit 0. 548 packages installed. `bun.lock` did not change. |
| `bun run lint` | Exit 0. No findings. A temporary bad file gave exit 1 with 2 errors, thus the command reads the files. |
| `bun run format:check` | Exit 0. "All matched files use the correct format", 34 files. |
| `bun run typecheck` | Exit 0. "mobile typecheck: Exited with code 0". |
| `bun run test` | Exit 0 with `--pass-with-no-tests`. No test files exist before T4. |
| `bun run doctor` (in `apps/mobile`, runs `expo-doctor`) | Exit 0. "20/20 checks passed. No issues detected!" |
| `bun run x expo install --check` (in `apps/mobile`) | Exit 0. "Dependencies are up to date". |
| `bun run x expo export --platform ios --platform android` | Exit 0. One Hermes bundle for each platform (iOS 4.9 MB, Android 5.2 MB). The output is deleted. |
| `bun run x expo prebuild --clean` | Exit 0 when the shell has a UTF-8 locale. |
| `xcodebuild -workspace Scanner.xcworkspace -scheme Scanner -configuration Debug -sdk iphonesimulator -derivedDataPath build CODE_SIGNING_ALLOWED=NO build` | "BUILD SUCCEEDED". Xcode 27.2. |
| `./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a` with `ANDROID_HOME` set, on JDK 25.0.1 | "BUILD SUCCESSFUL in 7m 46s". 466 tasks. |
| `grep -r "StyleSheet" apps/mobile/src` | No match. |
| Identity grep | `dev.scanner.app` is only in `brand.json`. "scanner" is in `brand.json`, in `README.md` (title and description) and in the Material Symbol name `document_scanner` in `scan-fab.android.tsx`. |

Build outputs (generated, git ignores them):

- `apps/mobile/ios/build/Build/Products/Debug-iphonesimulator/Scanner.app`, bundle identifier `dev.scanner.app`.
- `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`, package `dev.scanner.app`, `arm64-v8a` only.
- URL scheme `scanner`. Metro: `bun run start` in `apps/mobile`.

Changed decisions and deviations:

| Subject | Result | Evidence |
| --- | --- | --- |
| React Native version | 0.88.1, not 0.88.2. The row in "Decisions" is not correct for this item. | `expo install --check` gave "react-native@0.88.2 - expected version: 0.88.1". The Expo `versions` endpoint has `facebookReactNativeVersion: "0.88.1"`. `bundledNativeModules.json` and the templates have 0.88.2. Prebuild prints "Using react-native@0.88.1 instead of recommended react-native@0.88.2". |
| Bun linker | `linker = "hoisted"`, not `isolated` | With the isolated linker, Expo Doctor found two copies of `expo-constants`, `expo-linking` and `expo-font`. With the hoisted linker the result is 20/20. |
| Expo CLI script | `bun run x expo <command>` (`x` is `bun --env-file=../../.env x`) | `bunx expo` in `apps/mobile` does not load the root `.env`. A script with the name `expo` made Expo Doctor fail. |
| `expo-font` | Added as a dependency | It is a peer dependency of `expo-symbols`. Expo Doctor reported it. |
| Formatter exclusions | Oxfmt ignores `DESIGN.md`, `odd/` and `*.icon/` | Oxfmt wanted to change `DESIGN.md`, which the writer must not touch. Remove the exclusion after the owner formats the file one time. |
| Android ABI | The debug build used `arm64-v8a` only | Shorter build. An x86_64 emulator needs a build without the `-PreactNativeArchitectures` flag. |
| App icon and splash image | Expo template images | No brand assets exist. The splash background colours are hex values in `app.config.ts` because a config plugin cannot read CSS tokens. |
| `uniwind-types.d.ts` | Kept in git | A clean clone needs it for the type check before Metro runs. |
| iOS Scan button tint | Not tinted | `NativeTabs.Trigger` with `role="search"` has no colour property. |
| HeroUI tokens not mapped | `--segment` and the status colours keep the HeroUI defaults | `DESIGN.md` gives no values for them. |

Open items for the parent:

- The app is not started on a device. That is T3.
- CocoaPods needs `LANG=en_US.UTF-8` in a shell that has no UTF-8 locale. This is a machine condition, not a repository condition.
- `ARCHITECTURE.md` gives generic layer and module descriptions. The writer did not have the spec artifact.

### T4 and T5: writer report (2026-12-08)

Status: done. No commit. The task checkboxes are not changed.

Checks (all run from the repository root after the last code change):

| Command | Observed result |
| --- | --- |
| `bun run test` | 50 pass, 0 fail, 62 expect() calls, 8 files |
| `bun run lint` | exit 0, no findings |
| `bun run format` then `bun run format:check` | "All matched files use the correct format." |
| `bun run typecheck` | `mobile typecheck: Exited with code 0` |
| `cd apps/mobile && bun run doctor` | 20/20 checks passed |
| `grep -rn "StyleSheet" apps/mobile/src` | no output |
| `grep -rnE "style=\{" apps/mobile/src` | no output |
| `grep -rnE "\[#\|bg-(red\|green\|blue\|gray\|zinc\|neutral\|slate\|yellow\|lime)-" apps/mobile/src --include='*.tsx'` | no output. In zsh the pattern `--include=*.tsx` must have quotes. |
| `bun run test` with `TZ=Asia/Kolkata`, `America/Bogota`, `Pacific/Auckland` | 50 pass in each zone (run before the UI work) |

TDD evidence (RED, then GREEN):

| Unit | RED | GREEN |
| --- | --- | --- |
| `filterDocuments` | "Cannot find module './document'", then a stub: 1 pass, 6 fail | 7 pass |
| `buildRoutingSlip` | stub: 10 pass, 4 fail | 14 pass |
| `formatPageCount`, `formatDayMonth`, `formatTime` | stub: 14 pass, 7 fail | 21 pass |
| `isSameDay` | "Export named 'isSameDay' not found": 22 pass, 2 fail, 2 errors | 39 pass |
| `listLibraryRows`, `getDocumentDetail`, `getScanDestinationLine` | stubs: 21 pass, 16 fail | 39 pass |
| Sample adapters and composition root | "Cannot find module './composition-root'" and "'./sample-library'": 39 pass, 2 fail, 2 errors | 50 pass, 8 files |
| Step `position` in the slip view model | 48 pass, 2 fail | 50 pass |

The UI has no automatic tests. The check of the UI was on the iOS Simulator (iPhone 18 Pro, iOS 27.0) and the Android Emulator (Pixel 10 Pro, Android 17.0), in light and dark.

Device results:

- Library: search and filters work on the two systems (query " Bank" gives "Bank letter"; with the filter Receipts the result is "No documents match."). A row opens `document/<id>`.
- Scan: opens from the iOS Scan button and the Android FAB. Close and Done go back to the Library. Torch changes only its selected state. The mode selector changes the selected mode. The status bar content is light.
- Document: shows the page preview, "1 of 2" and the routing slip with the four steps of the sample. An unknown id shows "This document is not on this phone."
- Android light theme: the status bar icons are dark now. `statusBarStyle` comes from the theme in each stack.
- Text size `extra-extra-extra-large`: the library row and the slip wrap, and no text is cut. A long route tag moves below the row text.
- Screenshots (ten PNG files) are in the scratchpad of the session, not in the repository.

Decisions and deviations:

| Subject | Result | Reason |
| --- | --- | --- |
| `exported` event | Holds `routeName` and `host` at the time of the export | The slip stays correct when a route changes later. |
| Android bottom bar | `HorizontalFloatingToolbar` from `@expo/ui/jetpack-compose` with its FAB slot. The overflow menu is `Stack.Toolbar` with `placement="right"`. | `Stack.Toolbar` at the bottom has no FAB slot on Android. `@expo/ui` 58 has no docked `BottomAppBar`. |
| iOS search bar | `Stack.SearchBar` with `placement="stacked"` | The search bar did not show with the default placement. The placement change and an app relaunch were done together, thus the cause is not isolated. |
| New tokens | `page`, `camera`, `on-camera`, `camera-control`, with the same value in the two schemes | A scanned page and the camera screen do not change with the scheme. `DESIGN.md` has no values for them. |
| Scan strip | Background `page`, text `camera` | The strip must stay paper-coloured on the camera image in the dark scheme. |
| Toolbar menu items | "Rename" and "Delete", with no action | A menu must have items. They are placeholders and are not in `DESIGN.md`. |
| List | `FlatList` | No new dependency. |
| iOS grouped list | No dividers between rows | House rule in `DESIGN.md`. |
| `unicorn/no-array-sort` | Off in `.oxlintrc.json` | Hermes has no `Array.prototype.toSorted`. The app failed at run time with it. |
| `bun-types` 1.4.4 | New development dependency, with `src/bun-test.d.ts` | Types for `bun:test`. No run-time code, no telemetry. |
| `ThemedSymbol` | `withUniwind(SymbolView)` in `shared/ui` | Colours for system symbols from tokens, with no inline style. The name `Symbol` broke the React Compiler output, because it hid the JavaScript global. |
| Sample document types | Electricity bill and Pharmacy receipt: receipt. Bank letter and Car insurance: letter. Passport: id. Rent contract 2026: other. | `DESIGN.md` gives no types. |
| Dev client "Tools button" | Set to off on the Android Emulator | The button was on top of the search field in the screenshots. It is a device preference, not repository state. |

Exceptions to the styling rule: none in the code. The real camera overlay will need one: the detected page has four corner points from the detector, and a quadrilateral cannot be a class. It will need `react-native-svg` (or a Skia canvas) and measured coordinates. The mock uses a rectangle with class-based corners.

Open items for the parent:

- The date line has no year. A document from a different year shows only the day and the month.
- The detail line of a library row uses the muted colour. The house rule "running text is in full ink" applies to running text; confirm that this label is not running text.
- `docs/proposals/routing-slip-event-log.md` has six open questions.
- The toolbar actions, "Change" and the shutter do nothing.

### T6: parent check (2026-12-08)

Receipt-driven development is off on this machine, thus no native review ran. `gentle-ai review assess` gave the tier "high" because the files were not tracked. The independent checks were the parent device check and one read-only reviewer (Opus 5.5).

Parent device check, with the ten screenshots in `docs/screenshots/2026-12-08/`:

| Finding | Correction | Evidence |
| --- | --- | --- |
| Android dark scheme: the Crop, Sign and Text icons of the Document toolbar were almost not visible | `tint` on each `Icon` in `document-toolbar.android.tsx` | `android-document-dark.png` |
| iOS light scheme: secondary text on white had a contrast of approximately 3.4:1 | `--muted-light: #3c3c43cc` in `global.css`, recorded in `DESIGN.md` | `ios-library-light.png` |

Reviewer result: no blocking finding. Five findings were accepted and corrected:

| Finding | Correction |
| --- | --- |
| The export step showed a time with no day when a step with no day was on the new day | The comparison uses the last step that shows a day. Test first: 8 pass, 1 fail, then 51 pass. |
| Lint gaps: domain and application could import `composition-root`; `ui` could import infrastructure; routes had no rule | New patterns and two new overrides in `.oxlintrc.json`. Three probe files gave three `no-restricted-imports` errors. |
| The library tag reads `Document.routeId` and the slip reads the event log | The invariant is written in `docs/proposals/routing-slip-event-log.md`. No code change. |
| An empty event log showed the heading and the line "No company server saw this scan." | `RoutingSlip` renders nothing when there are no steps. |
| Accessibility: the row was a button, the Torch control used `selected` | The row is a link. Torch is a switch with `checked`. iOS snapshot: `[switch] "Torch" [unchecked]`. |

Not changed: the document types in the domain test fixtures are not the same as in the sample data. The fixtures are independent of the sample. The month names in `format.ts` stay as they are.

Incident: three temporary lint probe files were made in `src`, one of them in `src/app`. Metro read it as a route and the two devices showed an error toast. The files were deleted, the toast was closed, and the screens were checked again. Make probe files outside `src/app`.

Last run of the checks (after all corrections): `bun run test` 51 pass, 0 fail, 8 files; `bun run lint` no findings; `bun run typecheck` exit 0; `bun run format:check` pass.

Commits for T6 and the documents: 0c29df8 (documents), ec95ed8 (screenshots).

Not done in this round:

- No automatic UI tests. No check on an iOS 26.0 simulator. The iOS More menu and the Android overflow menu were not opened on a device.
- The toolbar actions, "Change", the shutter, "Rename" and "Delete" do nothing.
- No native review (the switch is off).

## Next step

Milestone M0 of the spec: the Nitro image pipeline spike, the reproducible F-Droid build proof, the SQLCipher test, and the public test set (F41). Before that, the owner answers the six open questions in `docs/proposals/routing-slip-event-log.md`.
