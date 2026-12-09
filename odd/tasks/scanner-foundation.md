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
| Expo SDK | 58 (`expo` 58.1.2, React Native 0.88.2, React 19.3.0) | Latest stable |
| TypeScript | `~6.0.3` (SDK 58 pin), not 7.0.2 | No evidence that Expo supports TypeScript 7 |
| Domain tests | `bun test` | Zero dependencies; Jest with `jest-expo` comes with component tests |
| Styling rule | `className` with HeroUI theme tokens on HeroUI components and on React Native layout primitives | HeroUI Native has no layout primitive; its docs use this method |
| Android JDK | Gradle runs on JDK 25 and uses the JDK 17 toolchain in `~/.gradle/jdks` | React Native 0.88 Gradle plugin requests toolchain 17 |
| Delivery strategy | `exception-ok`: no pull request in this round | Owner instruction: no remote, no pull request |

## Tasks

- [ ] T1 Repository root and tooling. Route: delegated writer (2+ non-trivial files). Checks: `bun run lint`, `bun run format:check`, `bun run typecheck`, `bun run test` from the root.
- [ ] T2 Mobile base: Expo SDK 58 app, identity in one config, HeroUI Native provider and theme (light, dark, per platform), native tabs and native stack, placeholder routes. Route: delegated writer. Checks: `expo-doctor`, iOS simulator build, Android debug build.
- [ ] T3 Device check of the base on the iOS Simulator and the Android Emulator. Route: parent with device tools.
- [ ] T4 Domain and application layers: documents, routes, document event log, routing slip. Test first with `bun test`. Route: delegated writer.
- [ ] T5 Screens: Library, Scan, Document, and the routing slip component. Route: delegated writer.
- [ ] T6 Device check of the three screens on the two systems, comparison with the mockup definition, corrections. Route: parent with device tools; corrections inline or delegated.
- [ ] T7 Final report: decision with sources, layout, versions, verification results, screenshots, risks, next step.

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

## Next step

T1 and T2.
