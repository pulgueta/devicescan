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
- `ui` gets data only from `composition-root.ts`. It imports view-model types and plain state functions (no React, no native code) from `application`.
- A route in `src/app` stays thin. It reads the route parameters and renders a screen from a feature.

Oxlint enforces the rules for `domain` and `application` with `no-restricted-imports`. Refer to `.oxlintrc.json`.

## Composition root

`apps/mobile/src/composition-root.ts` is the one place that selects the adapters. It exports one function for each use case that a screen needs. There is no dependency injection framework. The library adapters are the SQLite adapters on the encrypted database `library.db`. The routes are still in-memory sample data: `export/infrastructure/sample-routes.ts`. To connect a different adapter, write an adapter for the port and change only this file.

At the app start, the root layout calls `startApp()` through `shared/ui/use-app-start.ts`. It runs these steps one time, in this order, before the first write:

1. Clean-up: `PageFiles.removeTemporaryFiles()`, then the work folder and the `ImagePicker` folder are emptied, then the temporary photo files of the camera are removed. Refer to [Photo import](#photo-import) and [Camera capture](#camera-capture).
2. Backup exclusion: the database folder and the page folder are made and excluded from the system backup. Refer to [System backup](#system-backup).
3. The encrypted database opens and `migrate()` runs.

`library/application/open-library.ts` has this order. A failure of a step stops the start, and the database does not open. Each use case that needs the library waits for the same start. When the start fails, the Library and the Document screen show an error and the import gives the `library` failure ("The library did not open. Close the app, then open it again.").

The composition root also supplies the local time offset of the device. Application code does not read the time zone, thus the tests give the same result in each time zone.

## Encrypted database

The app database is a SQLCipher database with FTS5. The `expo-sqlite` config plugin in `apps/mobile/app.config.ts` turns on the two options. `security/application/database-key.ts` gives the database key: 256 random bits that the app makes on first use and keeps in the iOS Keychain or the Android Keystore with `expo-secure-store`. `shared/infrastructure/encrypted-database.ts` opens a database with this key and fails with a clear error when the key is wrong.

The development screen `devicescan://dev/storage-check` proves the encryption, FTS5, the search speed, the app schema, the page files and the backup exclusion of the library folders on a device. It writes its result to the Metro log in a line that starts with `STORAGE_CHECK`.

## Storage schema

`shared/infrastructure/migrations.ts` holds the schema of the app database as a list of migrations. Schema version 2 has these tables (version 2 added `documents.is_draft` and `pages.source`):

| Table             | Contents                                                                                                                                                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `documents`       | `id`, `title`, `doc_type`, `created_at`, `route_id`, `is_draft` (0 or 1). The page count comes from `pages`.                                                                                                                        |
| `pages`           | `id`, `document_id`, `position`, `image_file`, `original_file`, `filter`, `filter_intensity`, `remove_shadows`, `crop_quad` (JSON), `rotation`, `width`, `height`, `source` (`camera`, `import` or `NULL` for a page of version 1). |
| `document_events` | `id`, `document_id`, `kind`, `occurred_at`, `payload_json`. Append-only.                                                                                                                                                            |
| `routes`          | `id`, `kind`, `short_name`, `full_name`, `host`.                                                                                                                                                                                    |
| `settings`        | `key`, `value`. Keys: `capture.autoCapture` (`on` or `off`), `capture.mode` (`batch` or `single`).                                                                                                                                  |

Times are integers in milliseconds, UTC. A list of names, for example the filters, has no `CHECK` constraint, because SQLite cannot change a constraint without a copy of the table. Each column with JSON (`crop_quad`, `payload_json`) has a `json_valid` `CHECK` constraint.

Foreign keys:

- The delete of a document deletes its pages and its events (`ON DELETE CASCADE`).
- A route that a document holds in `route_id` cannot be deleted (`ON DELETE RESTRICT`). A `NULL` route would show "Phone only" for a document that left the phone.
- A partial unique index (`documents_one_draft`) permits at most one row with `is_draft = 1`: the open batch. Refer to [Batch and review](#batch-and-review).
- Two triggers refuse an update or a delete of an event. Only the cascade delete of its document removes an event. `INSERT OR REPLACE` deletes the old row without the delete trigger, unless `PRAGMA recursive_triggers` is on. Thus `migrate()` turns it on.

Migration rule:

- `PRAGMA user_version` holds the schema version. `migrate()` applies each missing migration in its own transaction and sets the version in the same transaction. It reads the version again in each transaction, so two calls at the same time do not apply a migration two times. It gives the version that the database holds at the end.
- `migrate()` fails with a clear error when the database has a newer version than the app.
- Do not change a migration after a release. Add a new migration.
- Call `migrate()` once after each open. It turns on foreign keys and recursive triggers, which SQLite sets for each connection.
- Foreign keys are off while the migrations run, as the SQLite procedure for a table change says (copy, drop, rename). With foreign keys on, the drop of a table deletes the child rows (cascade). SQLite ignores `PRAGMA foreign_keys` in a transaction, thus `migrate()` sets it before the first migration and after the last one, also when a migration fails.
- In each migration transaction, `PRAGMA foreign_key_check` runs after the statements of the migration. When it finds a broken reference, the migration fails and rolls back, and the version does not change.

Transaction rule:

- An event and the column that it changes are written in one transaction. For example, an `exported` event and `documents.route_id`.
- A new document, its pages and its first events (for example `captured`, `processed`, `encrypted`) are written in one transaction (`DocumentStore.create()`). Thus no document is without an event. `EventRecorder.append()` writes the events after that.
- A draft (the open batch) has no events. Save clears `is_draft` and appends the first events in one transaction (`DraftStore.saveDraft()`). Thus no saved document is without an event.
- Each statement on the app database goes through the queue of its connection in `shared/infrastructure/sql-transaction.ts`: `inTransaction()` for each write, `inQueue()` for each read and each `PRAGMA`. `withTransactionAsync()` of `expo-sqlite` is a plain `BEGIN` and `COMMIT` on the one connection. Without the queue, a second transaction can start in an open transaction, and a read can see rows that a rollback then removes.
- The task of `inTransaction()` or `inQueue()` gets a handle with the statements of the connection. In the task, use only this handle. Do not call `inTransaction()`, `inQueue()` or a port method in a task: that call waits for the task, and the task waits for that call, so neither completes. A runtime check cannot tell a nested call from a call at the same time, and Hermes has no `AsyncLocalStorage`. Thus the rule is structural: in an adapter, the internal write functions take the handle, and each public method calls `inTransaction()` or `inQueue()` one time.
- Do not use `withExclusiveTransactionAsync()` of `expo-sqlite`. It opens a connection without the database key.

Adapters:

- `shared/application/sql-database.ts` is the type of the connection that the adapters use. The `expo-sqlite` database matches it.
- `library/infrastructure/sqlite-library.ts` implements the ports `DocumentRepository`, `DocumentStore`, `DraftStore`, `DocumentEventLog` and `EventRecorder`. `list()` and `findById()` read only rows with `is_draft = 0`.
- `shared/infrastructure/sqlite-settings.ts` implements the port `SettingStore` (`shared/application/settings.ts`) on the table `settings`.
- The tests run the adapters on an in-memory `bun:sqlite` database from `shared/test-support/bun-sql-database.ts`. Only tests import this file.
- The composition root uses these adapters. A document row also gives the image file of its first page (`first_page_file`), so that the Library can show its thumbnail.

## System backup

The database key is only on this device (Keychain or Keystore, "this device only"). A library that a system backup restores on a different device does not open. Thus the library does not go into a system backup (owner decision). The backup file of the app moves a library (owner decision Q9).

- iOS: the local Expo module `apps/mobile/modules/backup-exclusion` (Swift, Apple platforms only) sets `URLResourceValues.isExcludedFromBackup` on a folder and reads it back. The flag on a folder applies to all files in it. The app sets it at each start on the database folder (`Documents/SQLite`, the `defaultDatabaseDirectory` of `expo-sqlite`) and on the page folder (`Documents/pages`). The cache folder is not in the backup.
- Android: `android.allowBackup` is `false` in `app.config.ts`. The app has no setting for each folder, thus the adapter does nothing and the storage check says "Not on Android". Android 12 and later: on some devices `allowBackup="false"` does not stop a device-to-device transfer. A transfer follows the `<device-transfer>` rules of `android:dataExtractionRules`. The `expo-secure-store` config plugin sets these rules: they include only the shared preferences, without the `SecureStore` file. Thus a transfer does not copy the database or the page files.
- The port is `shared/application/backup-exclusion.ts`. The adapter is `shared/infrastructure/backup-exclusion.ts`.

## Page files

Each page image is one encrypted file in the folder `pages` in the document folder of the app. The port is `PageFiles` in `library/application/ports.ts`. A name comes from the app, for example a page id. The adapter refuses a name that is not 1 to 200 letters, digits, `.`, `_` and `-`, or that has `..`.

A page file is written one time. A new version of a page gets a new name, the database keeps that name, and the caller removes the old file after the database commit. A write to a name that has a file fails and does not change that file.

File format, version 1:

| Bytes | Contents                                                       |
| ----- | -------------------------------------------------------------- |
| 1     | Version, `0x01`. It is also the additional authenticated data. |
| 12    | Nonce. New random bytes for each write.                        |
| n     | AES-256-GCM ciphertext of the page.                            |
| 16    | GCM tag.                                                       |

- Key: HKDF-SHA256 of the data key from `security/application/database-key.ts`, with an empty salt, the info `page-files/v1` and a length of 32 bytes. Thus the database and the page files do not use the same key, and the key store holds only one secret. Do not change the info text: the app cannot then read the files that it wrote before.
- `security/application/page-cipher.ts` has the format. A read fails with a `PageFileError` when the file is too short, has an unknown version, or does not decrypt (a wrong key or a changed byte).
- `react-native-quick-crypto` (OpenSSL in a Nitro module) does the encryption. `security/infrastructure/node-crypto-primitives.ts` calls only `createCipheriv`, `createDecipheriv` and `hkdfSync`, which `node:crypto` also has. The tests use `node:crypto` through the same adapter.
- Write: `library/infrastructure/page-files.ts` writes the encrypted bytes to a temporary file `.<name>.<16 random hexadecimal characters>.tmp`, then renames that file to the name. Each write has its own temporary name. Thus of two writes of one name at the same time, one succeeds and the other fails.
- The rename does not replace a file. In `expo-file-system` 58, a move with `overwrite` deletes the target and then renames (iOS `FileSystemPath.swift`, Android `fsops/CopyMoveStrategy.kt`), and on Android a move without `overwrite` checks the target and then calls `File.renameTo`, which replaces a target. Thus `library/infrastructure/page-files-folder.ts` checks the target and then calls `moveSync` in one step of the JavaScript thread.
- Guarantees: after an app crash, a name has the complete file or no file, and a temporary file can stay. `PageFiles.removeTemporaryFiles()` removes these files and gives their count. The app start must call it before the first write. A power loss is not covered: `expo-file-system` 58 has no fsync, so the system can lose a write that it did not put on the disk. The GCM tag makes a damaged file fail on read. A read never gives wrong bytes.

The storage check runs the AES-256-GCM test vector of `security/application/aes-gcm-test-vector.ts` (test case 16 of the GCM specification) through `react-native-quick-crypto` and requires the published ciphertext and tag; the tests run the same vector through `node:crypto`. Then it writes a 5 MB page file and reads it, and writes a second file with the same bytes. It makes sure that the file on the disk does not have the plain bytes, that the two files have different nonces and that a wrong key cannot read the file. It removes the two files before and after the check.

## Image pipeline

`packages/image-pipeline` is a Nitro Module (`react-native-nitro-modules` and its code generator `nitrogen`). It has two HybridObjects: `ImagePipeline` for files, and `FrameDetector` for the camera frames of the [Live outline](#live-outline). It crops a page from a photo, corrects the perspective, makes the paper white and the text dark, and writes a JPEG file. It also makes smaller copies (thumbnails). The work runs on the Nitro thread pool, not on the JavaScript thread. A mutex in `HybridImagePipeline.cpp` lets only one call (`process`, `resize` or `writeTestPhoto`) run at a time in the app, because each call can use up to 400 MB of memory. The other calls wait.

Rules for each photo and each output file:

- Input: JPEG or PNG files. A 16-bit PNG becomes 8-bit, and a PNG with transparency is put on white. The decoder reads the file header before it allocates memory for the pixels. It refuses a file whose header does not read, an image of more than 64 megapixels, and a file whose decode needs more than 400 MB of memory (`cpp/core/codec.cpp` has the formula). Thus a 64-megapixel progressive JPEG or 16-bit PNG gives an error, not a stop of the app. A 50-megapixel baseline JPEG and a 12-megapixel photo are in the limit. One exception: an interlaced 16-bit RGBA PNG file of 12 megapixels and more than approximately 55 MB.
- Orientation: the decoder reads the EXIF orientation of a JPEG file and turns the pixels upright. A damaged or absent EXIF segment gives orientation 1. Corners that the app gives are in the upright photo.
- Working size: a photo of more than 16 megapixels is downscaled to 16 megapixels or less (area-average filter, same aspect ratio) before the perspective step. The corners are scaled in the same way. A 12-megapixel photo (4032 × 3024) is not downscaled. The result of `process` gives the source size and the working size.
- No metadata: an output JPEG file has no EXIF or XMP segment and no comment. Thus no location, time or device data of a photo goes into a page. The host tests check this.
- Atomic output: each output file is written to a temporary file `.<16 random hexadecimal characters>-<number>.tmp` in the same folder, then renamed. The random part is new for each process. A failure leaves no part of a file at the output path, and removes the temporary file. After an app crash, the output path has the earlier file or the new file, and a temporary file can stay. A power loss is not covered: there is no fsync. Callers write to a temporary folder that the app empties at each start.
- JPEG edges: an output edge of more than 65535 pixels gives an error, because the JPEG frame header has 16 bits for each edge.

Outline detection (`cpp/core/detect.cpp`): when the caller gives no corners, `process` finds the four corners of the page itself (`cpp/core/process.cpp`). It decodes the photo one time, makes from the decoded pixels a copy with a long edge of 384 pixels or less (the same pixels as a separate decode with this maximum edge), makes a gray copy of it and finds the outline. Then it makes the page in this outline, or in the full photo when it found no outline. The result gives the corners, the confidence and the time of the detection (`detect`). A second decode for the detector took about 400 ms on the Android Emulator for a 12-megapixel photo, and the detection itself takes a few milliseconds. The core reads no file. It takes a gray image in memory, so that a camera frame can use it (T7). The steps are: a blur, the gradients (Sobel), thin edges with a threshold from the median gradient, straight lines (Hough transform), quadrilaterals from two pairs of lines, and a score for each quadrilateral. The score of a quadrilateral is the part of its weakest side that has a clear edge, with one polarity (a lighter or a darker inside) for the four sides. The best quadrilateral is the one with the highest score multiplied by the square root of its area. Then each side moves to the strongest edge near it (sub-pixel fit). The detector gives "no outline" when the score is below 0.8: a wrong outline is worse than no outline. The corners are in the upright source photo, in the same order as the corners of `process`. `cpp/tools/detect-photos.cpp` is the host program that `bun run accuracy` runs on the test set.

Detector on each platform (`cpp/core/choose-outline.cpp`):

- Android: the classic detector, for the still photo and for the camera frames.
- iOS, still photo (camera photo or imported photo): `process` also runs Apple Vision `VNDetectDocumentSegmentationRequest` on the same small copy of 384 pixels (`segmentDocument` in `ios/DocumentSegmentation.mm`, which gives the RGB pixels to Vision as a `CGImage` with no copy). The core has no Apple code: `HybridImagePipeline.cpp` gives a `Segmenter` function to `processPhoto`, and Android gives none. The pure function `chooseOutline` uses the Vision outline when its confidence is `kMinSegmentationConfidence` (0.8) or more and its corners, clamped into the photo, make a convex quadrilateral. Then it scales the corners to the source photo and puts them in the order of the classic detector. If not, it uses the result of the classic detector, which can be "no outline" (then the page is the full photo, as before). When Vision fails with an error, the photo also gets the classic result. The photo is decoded one time. The result of `process` gives the confidence of the outline that it used.
- iOS, camera frames: Vision on the pixel buffer (refer to [Live outline](#live-outline)). An outline with a confidence below `kMinSegmentationConfidence` is not shown. The result keeps the confidence of Vision.
- Image for Vision: the small copy, because it exists already and the size changes the result little. On the test set (photos with a long edge of 1024 pixels), Vision on macOS with no limit gave a mean IoU of 90.1 % on a copy of 384 pixels, 91.3 % on 512, 91.0 % on 768 and 90.3 % on 1024. A larger copy needs one more downscale of the 12-megapixel photo.
- Confidence limit: one value for the frames and the photos. No data shows a need for two values, and the frame time on an iPhone is not measured yet. Data (Vision on macOS, the 384-pixel copy, the 100 photos): Vision gives an outline for each photo, 74 correct (IoU 0.9 or more) and 26 wrong. 14 results have a confidence of exactly 0 (6 correct, 8 wrong), and 51 have 0.99, the highest value. Each other correct result has 0.808 or more. 5 wrong results are between 0 and 0.808 (0.605 to 0.802), and 13 wrong results have 0.88 or more (up to 0.967). Thus the confidence does not find all wrong outlines. The limit 0.8 removes the 14 results with 0 and 4 of the 5 wrong results in the gap, and keeps each correct result with a confidence above 0. A higher limit removes more wrong outlines and also correct ones: 0.9 gives 78.3 % (10 wrong, 17 with no outline), 0.95 gives 72.9 % (4 wrong, 24 with no outline). A lower limit (above 0) gives 85.7 %, but 18 wrong outlines: a wrong outline is worse than no outline, because with no outline the app knows that the crop needs a person (T9).
- Figure: `bun run accuracy:vision` (macOS 12 or later) builds `detect-photos` with Vision and runs the same check. It gives 82.7 % (no outline counts as 0): 12 photos with no outline, 14 wrong outlines, app figure 87.1 %. The classic detector gives 43.6 %. The two halves of the set (the first and the last 50 photos of `annotations.json`) give 88.7 % and 76.7 %. This figure is an estimate for iOS: Vision on macOS can use a different model from Vision on iOS. The limit comes from the same 100 photos, thus the figure is an in-sample figure. The first Vision call in a process loads the model (about 0.5 s on the Mac of the measurement); the next calls take about 2 to 3 ms on the small copy. Not measured on an iPhone.
- iOS Simulator: the still photo does not use Vision there (`photoSegmenter` in `cpp/HybridImagePipeline.cpp`), only the classic detector. Vision gives wrong outlines in the simulator with a high confidence: on the iOS 26.0 and 27.0 simulators, photos that macOS detects correctly with a confidence of 0.99 got a strip at the bottom of the photo with a confidence of 0.97 and 0.83, or the full photo with a confidence of 0. Thus the Vision path of the app is not proved on iOS: it needs a check on an iPhone.

```
packages/image-pipeline/
  src/specs/image-pipeline.nitro.ts  The TypeScript interface. Nitrogen reads it.
  src/index.ts                       Makes the Hybrid Object `ImagePipeline`.
  cpp/core/                          The shared core. Plain C++ 20 with no platform dependency.
  cpp/vendor/stb/                    The JPEG and PNG decoder and the JPEG encoder (stb, source only), with its licence.
  cpp/HybridImagePipeline.*          Connects the core to the Nitro interface.
  cpp/tests/core-tests.cpp           Host tests for the core.
  cpp/tools/detect-photos.cpp        Host program: runs the outline detector on photo files, for the test set (also built with Apple Vision on macOS).
  ios/DocumentSegmentation.*         Apple Vision document segmentation (iOS build and the Vision build of detect-photos).
  nitrogen/generated/                Code from nitrogen. It is in git. Do not edit it.
  ImagePipeline.podspec              iOS build: CocoaPods compiles cpp/ and the generated code.
  android/                           Android build: CMake compiles the same cpp/ files.
```

The iOS pod and the Android CMake project compile the same files in `cpp/`. Only the entry points are different: the generated Objective-C++ file on iOS, and `cpp-adapter.cpp` with `ImagePipelinePackage.kt` on Android.

After a change to the spec file, run `bun run specs` in `packages/image-pipeline` and commit the changed files in `nitrogen/generated`. The app build does not run nitrogen.

`bun run test:native` at the repository root builds the host tests with the C++ compiler of the system and runs them. `bun run test` does not run them.

In the app, `imaging/application/ports.ts` is the port and `imaging/infrastructure/nitro-image-pipeline.ts` is the adapter. The development screen `devicescan://dev/pipeline-check` writes a synthetic 12-megapixel photo, finds its outline 5 times, processes it 5 times, and shows the time of each stage against the 1.5 s limit. The total of a run is one detection and one page run. The "Detect" row shows the median and maximum time of the detection (decode and detection), and if the last detection found an outline. Then it makes a 400-pixel thumbnail of the photo 5 times and shows the time, and processes the same photo stored turned with EXIF orientation 6. The turned photo passes when its upright size and its page size are the same as from the first photo. The screen shows each page, so that a person can see that the second page is upright. It writes its result to the Metro log in a line that starts with `PIPELINE_CHECK`.

## Photo import

A person imports one photo from the photo library of the phone (`capture/application/import-photo.ts`). The scan screen has the action "Import a photo". There is no mode selector (owner decision Q14).

- Picker: `capture/infrastructure/photo-picker.ts` calls `launchImageLibraryAsync` of `expo-image-picker` for one image, with no editing, no video, quality 1, no EXIF and no base64. The system picker needs no permission, thus the app asks for none. On iOS, the mode `Compatible` gives a JPEG for a HEIC photo. The app config turns off the permissions of the package: the plugin options are `false`, and `android.blockedPermissions` removes the permissions of its Android manifest.
- Plain files: plain (not encrypted) files are in the folder `work` in the cache folder of the app (`imaging/infrastructure/work-folder.ts`), and for a short time in the folders where `expo-image-picker` and the camera write a photo. `expo-image-picker` writes a copy of the picked photo, with its EXIF data, to the folder `ImagePicker` in the cache folder (iOS and Android). The camera writes each photo, with its EXIF data, to a temporary file: on iOS `<UUID>.jpeg` in the folder `tmp` of the app, on Android `VisionCamera_<number>.jpg` in the cache folder (`capture/infrastructure/camera-temporary-files.ts`). The app moves the photo into `work` at once. When the move fails, the app removes the photo. When a camera capture fails, the app removes the temporary photo files of the camera before the job ends: on Android, the camera writes the file before the capture ends and can fail after that, with no path for the app. One job runs at a time, thus no capture writes a file during this clean-up. The pipeline writes its output to `work`. At each start, before the first write, the app empties `work` and `ImagePicker` and removes the temporary photo files of the camera (only these names; the other files of `tmp` and of the cache folder stay).
- Android manifest: the config plugin `apps/mobile/plugins/with-no-image-picker-extras.js` removes two entries that `expo-image-picker` adds: the service `com.google.android.gms.metadata.ModuleDependencies` and the `<queries>` for the camera apps (`IMAGE_CAPTURE`, `ACTION_VIDEO_CAPTURE`).
- Steps: `process` with no corners (one decode: the detector finds the outline, on iOS Apple Vision first and the classic detector when Vision is not sure, and the page is in it, or in the full photo when it found no outline; the import stores the outline, or the full-frame quad with `noOutlineFound`), `resize` to a 400-pixel thumbnail, then three encrypted page files: the page, the original photo and the thumbnail. Then one row adds the page to the open batch, with the source `import` (`addPageToBatch`; refer to [Batch and review](#batch-and-review)). Save writes the events `captured`, `processed` (with no word count, because no text recognition ran) and `encrypted`. Shadow removal is off for a new page until it exists (F29). The title is `Scan <day> <month> <year>, <time>`, for example "Scan 9 Dec 2026, 14:02".
- No outline: when the detector found no outline, the page uses the full photo and has `noOutlineFound: true` (`library/domain/page.ts`). The SQLite adapter keeps it as the key `"noOutlineFound": true` in the `crop_quad` JSON of the page, because it tells where the crop comes from. Thus it needs no migration. This record is for the manual crop (T9). The events do not record it: the event `processed` is for the document, and its slip text "Cleaned on this phone" stays true.
- Order rule: the page files are written first and the database row after them. Thus a database row never refers to a file that is not there. When a step fails, the import removes the page files that it wrote. The import always removes its plain files in the work folder.
- Crash gap: after an app crash between the file writes and the database write, page files with no database row can stay in `pages`. No step removes them at this time.
- Thumbnail name rule: the thumbnail of a page image is `<image file>.thumbnail` (`library/application/page-file-names.ts`). The database does not keep this name. A new image of a page gets a new name, thus it also needs a new thumbnail.
- Library thumbnails: `library/application/thumbnails.ts` decrypts a thumbnail in memory and gives a `data:` URI. A plain thumbnail is never written to the disk. A small cache in memory keeps the last 60.
- Page image: the Document screen shows the processed page in the same way (a `data:` URI from memory). A second cache keeps the last 3 page images. The React Native `Image` component does not write a `data:` URI to a disk cache: on iOS, `RCTDataRequestHandler` reads the URI in memory and the decoded image cache is in memory; on Android, the Fresco sequence for a `data:` URI has no disk cache step (Fresco 3.7.0, `ProducerSequenceFactory`).

## Camera capture

The scan screen shows the back camera and takes one photo with the shutter (`capture/application/import-photo.ts`, `importCameraPhoto`). The photo goes through the same steps as an import, and the event `captured` has the source `camera` ("Captured" in the routing slip). The page goes into the open batch. Refer to [Batch and review](#batch-and-review), to [Live outline](#live-outline) for the outline over the preview and to [Auto-capture](#auto-capture) for the photo without the shutter.

- Library: `react-native-vision-camera` 5.2.5 (Nitro Module, AVFoundation on iOS, CameraX on Android) and its dependency `react-native-nitro-image`. The package has no config plugin. `app.config.ts` adds the Android permission `CAMERA`, and the `expo-image-picker` plugin writes our text for `NSCameraUsageDescription`. The app asks for no microphone and no location permission.
- No code scanner: in version 5 the code scanner is the separate package `react-native-vision-camera-barcode-scanner`, which uses ML Kit. The app does not install it. A test makes sure that no barcode or ML Kit package is in the app dependencies.
- Android manifest: the config plugin `apps/mobile/plugins/with-no-camera-extras.js` removes the microphone `uses-feature` of the library, and the `uses-library androidx.camera.extensions.impl` and the `<queries>` intent `VENDOR_ACTION` of CameraX Extensions. These load the closed vendor library of the phone maker for night and HDR modes, which the app does not use. The camera `uses-feature` stays, with `required="false"`. The video part of CameraX adds `androidx.media3`, which declares `ACCESS_NETWORK_STATE`. The app records no video and uses no network, thus the same plugin removes this permission from the release package, through the manifest of the `release` build type. The debug package keeps it: the Expo development launcher needs it to find the bundler. The disabled CameraX service `MetadataHolderService` stays: CameraX reads its default configuration from it.
- Lens: `capture/infrastructure/vision-photo-camera.ts` chooses the default back camera of the platform, `getDefaultCamera("back")` (F34: the main lens). On iOS it is the back wide-angle camera, not a virtual camera such as the triple camera, which can change to the ultra-wide lens at a short distance. On Android it is the CameraX default back camera, which is the logical main camera. When this gives no camera, a ranking of the back cameras chooses one. In it, a lens of the type `unknown` (each physical lens of a logical camera on Android) does not lose against an ultra-wide or a telephoto camera.
- Photo: JPEG (the pipeline reads only JPEG and PNG; the iOS default is HEIC), a target of 12 megapixels in 4:3, quality 0.95, priority on quality, no flash, no location. The camera writes the EXIF orientation, and the decoder turns the pixels upright.
- Permission: the screen asks one time when it opens (`capture/application/scan-camera.ts`). When the person refuses, the screen says what to do and has a button that opens the system settings. With no back camera (for example the iOS Simulator), the screen says "This device has no back camera." When the list of cameras does not load, the screen shows the failure text of the camera. In each state, "Import a photo" stays available.
- Lifecycle: the camera runs only while the scan screen is focused and the app is in the foreground. One capture or import runs at a time. When the person leaves the screen during the processing, the page goes into the batch, but the screen does not get the result (`capture/application/page-jobs.ts`). The torch is off when the screen opens, and it goes off when the camera stops or the screen is hidden.
- Composition: the port `PhotoCamera` is in `capture/application/ports.ts`. The adapter (`vision-photo-camera.ts`) and the camera view and hooks (`document-camera.tsx`) are in `capture/infrastructure`. The screen gets them from `composition-root.ts` (`useScanCamera`, `useCameraAccess`, `DocumentCameraView`, `takePhotoWithCamera`).

## Batch and review

Each page of the scan screen goes into the open batch (owner decision Q19). The batch is a draft document (`documents.is_draft = 1`, schema version 2), thus page edits of later tasks use the one `pages` table for drafts and saved documents.

- Page (`capture/application/import-photo.ts`, `addPageToBatch`): the encrypted page files first, then one row. The first page makes the draft (title `Scan <day> <month> <year>, <time>`, `created_at` at the start of the first page) and its page row in one transaction, with no event (`DraftStore.createDraft()`). Each next page goes at the position after the last (`DraftStore.addDraftPage()`). `pages.source` keeps `camera` or `import`. When a step fails, the files of this page are removed and the earlier pages stay; the person sees the failure text of the import. The partial unique index refuses a second draft.
- Save (`capture/application/batch.ts`, `saveBatch`): one transaction clears `is_draft` and appends `captured` (the time of the draft, the page count, the source: `import` only when each page is an import, else `camera`; `capture/domain/batch-source.ts`), `processed` and `encrypted` (the save time). The page count and the source come from the page rows that the same transaction reads: `DraftStore.saveDraft()` gives that draft to the function that makes the events. Thus the events always agree with the pages that the transaction saves, also when a page row comes after an earlier read. A change of a page in a draft writes no event (owner decision 4 of `docs/proposals/routing-slip-event-log.md`).
- Discard (`discardBatch`): one transaction reads the file names of the pages and removes the rows (the cascade removes the pages), and gives the names back (`DraftStore.discardDraft()`; an empty list when the document is not the draft). Then only the encrypted files of these pages are removed. When the rows are not removed, no file is removed. Crash gap: a crash during Discard after the rows are removed leaves encrypted page files with no row. No step removes them at this time.
- Order (`capture/application/batch-queue.ts`): the use cases that change the batch (a page job, Save and Discard) run one after the other, in one queue in `composition-root.ts`. Each reads the draft and then writes. Without the queue the steps can interleave: for example, Save completes during a page job, and the page job then makes a new draft with one page of the earlier batch. A Save or a Discard that starts while a page job runs waits for that job, and thus includes its page. The rule "one page job at a time" of the scan screen stays (`capture/application/page-jobs.ts`).
- Hidden: the Library list, the search and the document screen do not show a draft.
- Routes: `app/scan/_layout.tsx` is a stack in the full-screen modal `scan` of the root stack. `app/scan/index.tsx` is the camera; `app/scan/review.tsx` (the review screen, parameter `pageId`) is pushed on it. Save calls `router.replace` to `/document/[id]`: Expo Router 58 sends the `REPLACE` to the root stack, where the focused route is `scan`, thus the document screen replaces the camera and the review screen.
- Camera (`capture/ui/scan-screen.tsx`): the screen reads the batch when it opens (`getBatch`). In batch mode the camera stays open after each page; the strip above the shutter (`capture/ui/batch-strip.tsx`) shows the thumbnails in the order of the pages (decrypted in memory, no plain file) and the page count. A tap on a thumbnail opens the review screen at that page; "Done" opens it at the first page. An import also adds a page. Close keeps the batch. The screen reader hears "Page 2 added." after each page. While a page job runs, the thumbnails, "Done", Close, "Import a photo" and the switch "Batch mode" are disabled: the result of a page job uses the mode of its start.
- Mode: the switch "Batch mode" in the top row, beside "Auto-capture" (`accessibilityRole="switch"`). The setting is kept with the key `capture.mode` and the value `batch` or `single` (`capture/application/capture-mode-setting.ts`). A new installation, an unknown value or a library that does not open give `batch`. In single mode the review screen opens after each page.
- Review (`capture/ui/review-screen.tsx`): the selected page large, "Page 2 of 5", the strip, "Back to camera" (to add pages) and "Save". While the save waits or runs, "Save" shows a spinner and a second press does nothing. After the save, the screen reader hears "Document saved.". Retake, rotate, delete and reorder come later (T8b, T8c).
- Interrupted batch (`library/ui/unsaved-batch.tsx`): while a draft exists, the Library shows "N pages are not saved." with "Continue" (opens the camera with the batch) and "Discard". "Discard" opens a dialog that asks first ("Discard pages", "Keep pages"). Each page is in the database as soon as it is made, thus the message shows again after an app restart.
- Composition: `getBatch`, `saveCurrentBatch`, `discardCurrentBatch`, `getCaptureModeSetting` and `setCaptureModeSetting` in `composition-root.ts`.

## Live outline

While the camera of the scan screen shows its image, the app finds the page in the camera frames and draws its outline over the preview (F01). With no outline, it draws nothing. The outline is not used for the photo yet: `process` finds the outline of the photo itself.

- Frame path: the camera gives YUV frames to a frame output of `react-native-vision-camera` (`capture/infrastructure/frame-outline-detector.ts`, `FRAME_OUTPUT_OPTIONS`). The target size is 480 × 640 (4:3, the aspect of the photo and of the Android preview). On Android, CameraX gives the supported size that is nearest to this target (`ResolutionSelector` in `HybridFrameOutput.kt`). On iOS, the frames have the size of the preview stream (`enablePreviewSizedOutputBuffers`, which sets `deliversPreviewSizedOutputBuffers` in `HybridCameraFrameOutput.swift`, iOS 17 and later), and 480 × 640 is only the target in the selection of the camera format. The development screen shows the real size. The frame callback is a worklet of `react-native-worklets`, which the package `react-native-vision-camera-worklets` runs on the frame thread of the camera. It calls the Nitro HybridObject `FrameDetector` of `image-pipeline` synchronously, with no copy of the pixels, and writes the result into a shared value of `react-native-reanimated`. The UI thread draws the outline from it (`capture/ui/page-outline.tsx`, `react-native-svg`). The JavaScript thread does no work for each frame (only the development check gets each result).
- Threading: one detection at a time. The frame thread waits for the detection, and the camera drops the frames that come during it (iOS: `alwaysDiscardsLateVideoFrames`; Android: `ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST`, which keeps only the newest frame for the next detection). Frames do not go into a queue. The frame callback disposes each frame and its planes or pixel buffer, also after an error. A frame that the detector cannot read gives no outline.
- Detectors: one result shape on the two platforms (`FrameOutline`: corners normalized from 0 to 1 in the upright frame, in the order of `process`, the confidence, the upright frame size, the sharpness of the page, the frame time and the detection time). Refer to [Auto-capture](#auto-capture) for the sharpness.
  - Android: the classic C++ detector of the photo path (`detectFrame` in `cpp/core/detect.cpp`) on the luma (Y) plane, with its row stride and the rotation of the frame. It makes an upright gray copy with a long edge of 384 pixels or less, and gives the same result as `detectPage` on the same gray image (a host test checks this for each rotation and for a row stride larger than the width).
  - iOS: Apple Vision `VNDetectDocumentSegmentationRequest` on the pixel buffer of the frame, with the orientation of the frame (`ios/DocumentSegmentation.mm`). It is a small function with a pixel buffer and a rotation as input. Vision gives no outline when it finds no document. An outline with a confidence below `kMinSegmentationConfidence` (0.8, `cpp/core/choose-outline.hpp`) is not shown (refer to [Image pipeline](#image-pipeline) for the data).
- Orientation: the frames follow the orientation of the interface (the app is portrait only), as the preview does. The photo follows the orientation of the device, as before. Thus the camera view sets the orientation of each output itself (`orientationSource="custom"`). The camera format follows the photo output (`resolutionBias`), so the frame output does not make the photo smaller. The camera does not turn the frame pixels. The frame orientation tells the clockwise turn that makes the frame upright (`rotationOf` in `capture/domain/frame-outline.ts`): `up` 0°, `left` 90°, `down` 180°, `right` 270°. An upright phone with the back camera gives `left` (90°). The C++ detector turns its gray copy clockwise by this value, and Vision gets the EXIF orientation 6 for 90°. The comment of `rotationOf` gives the evidence in the library source.
- Mapping to the view: the preview fills its view (resize mode "cover") and its sides can be cut. `outlineInView` (`capture/domain/frame-outline.ts`) maps the corners in the same way. The outline view gets the plain functions and types from `capture/application/live-outline.ts`, not from `domain`.
- Hold rule (`capture/domain/outline-hold.ts`): a frame with no outline does not remove the outline for 300 ms after the last frame with an outline. A movement of each corner by less than 3 % of the frame moves the outline half the way: this removes the noise of the detector. There is no animation, thus reduced motion has no effect.
- Lifecycle: the detection runs only while the camera state is `ready`, the screen is focused, the app is in the foreground, the camera has started and no photo is in work (`shouldDetectOutline` in `capture/application/live-outline.ts`). After a failed photo, it starts again. When the detection stops, the frame output gets no callback. The library removes the callback on the frame thread some time later, thus a detection can complete after the stop. For this reason the shared value `isDetecting` goes to false before the outline is cleared, the frame callback writes no result while it is false, and the outline view draws nothing while it is false (`shownAfterResult`). Thus no old outline stays on the screen during a photo.
- Privacy: no frame, image or outline goes to disk or to the log. The frame output gives no frame-dropped log.
- Measure: the development route `/dev/outline-check` (`capture/ui/outline-check-screen.tsx`, only in a development build) shows the camera with the outline and, each second, the outlines and detector results per second and the median and maximum detection time of the last 3 seconds (`capture/application/outline-rate.ts`). It also shows the facts of the last frame: the frame size that the camera gives, the frame orientation, the turn that the app gives to the detector, and the upright size in the result. With these facts, a person can check the orientation on a device. The Metro log gets the rate and the times on a line `OUTLINE_CHECK`.
- Composition: the port `FrameOutlineDetector` is in `capture/application/ports.ts`. The adapters (`frame-outline-detector.ts`, `nitro-frame-detector.ts`) and the hook `useLiveOutline` (`document-camera.tsx`) are in `capture/infrastructure`. The screen gets them from `composition-root.ts` (`useScanOutline`, which gives `frameOutput`, `outline` and `isDetecting`).
- Library: `react-native-vision-camera-worklets` 5.2.5 (MIT, source only, no prebuilt binary). It needs `react-native-worklets`, which the app already has for `react-native-reanimated`.

## Auto-capture

When the page is in the view, large enough, stable and sharp, the scan screen takes the photo itself (F01). A switch on the scan screen turns auto-capture on and off. The capture is the same function as the shutter (`job.takePicture`), thus the one-job rule of `capture/application/page-jobs.ts` stays the only guard for the jobs.

- Sharpness (`packages/image-pipeline/cpp/core/sharpness.cpp`, `frameSharpness`): one C++ function for the two platforms. It reads the luma (Y) plane of the frame in the memory, with its row stride and its rotation, in the detected outline only, and makes no copy. The figure is the sum of the absolute Laplacian divided by the sum of the absolute gradient on the edge samples (gradient 32 or more of 510) in the outline: a blur makes the Laplacian much lower than the gradient. It does not change with the brightness or the contrast, and it does not change much with the page size, because it is a ratio of two sums on the same pixels. A frame with a long edge of more than 640 pixels is read at every n-th pixel (the preview-sized frames on iOS), so that the figure and the time do not depend much on the frame size. A sharp step edge gives about 1; an area with no edges, or fewer than 16 edge samples, gives 0. With no outline, the figure is not calculated and is 0. Android: `detectLuma` calls it on the same Y plane as the detector. iOS: `lumaSharpness` (`ios/DocumentSegmentation.mm`) locks the pixel buffer for reading and gives plane 0 to the same function. It accepts the two bi-planar 8-bit YUV 4:2:0 formats, `kCVPixelFormatType_420YpCbCr8BiPlanarFullRange` and `kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange`: plane 0 has one byte of luma for each pixel, and the luma range (full or video) does not change the figure much, because the figure is a ratio. Another format gives an error. The frame output of VisionCamera 5.2.5 with the pixel format `yuv` gives the full-range format (`AV+TargetVideoPixelFormat.swift`). Apple Vision does not clamp its corners: a corner can be a little out of 0 to 1. `frameSharpness` refuses such a corner, thus the figure gets a copy of the corners clamped to 0 to 1 (`cornersInFrame` in `sharpness.cpp`). JavaScript gets the corners of Vision with no clamp: a corner out of the view is a cut page in the stability rule, which is correct. A Vision result with a corner that is not a finite number (NaN or infinity) gives no outline, with no error. The host tests check that a sharp page gives a clearly higher figure than its blurred copy, that the turn, the row padding, the contrast, the page size and the frame size change the figure little, that only the area in the outline counts, that the figure reads the correct part of the frame after each turn (sharp detail only in one corner of the frame), the clamp of the corners, and the refusal of a wrong frame or wrong corners. Host time: about 0.07 ms on a 640 × 480 frame and 0.09 ms on a 1920 × 1440 frame (the detection is about 1.5 ms).
- Stability rule (`capture/domain/steady-page.ts`):
  - Stable: each corner stays within `STEADY_MOVE` (2 % of the frame diagonal; 16 pixels on 480 × 640) of its position at the start of the stable time for `STEADY_MS` (800 ms, on the clock of the camera). The reference does not follow the corners, thus a slow movement also starts the time again. The hold rule of the outline takes a change of less than 3 % of the frame as noise, thus the two limits are of the same size. A frame with no outline keeps the state for 300 ms (`OUTLINE_HOLD_MS`), as the outline does. A new frame size or a camera clock that starts again starts the time again.
  - Page fit (`pageFit`): the view decides, not the frame. The preview cuts two sides of the frame (resize mode "cover"), and `visibleArea` (`capture/domain/frame-outline.ts`) gives the part of the frame that the view shows. A corner nearer than `EDGE_MARGIN` (2 % of the view width or height) to a side of the view, or out of it, is a cut page at that side. A page cut at two opposite sides is too large. A page that fills less than `MIN_PAGE_AREA` (0.2) of the visible area (not of the frame) is small. A page that is not cut is in the visible area, thus the two areas are in the same units. When the view shows the full frame, at 0.2 an A4 page has about 150 dots per inch in a 12-megapixel photo. A tall phone shows about 60 % of the frame width: then 0.2 of the view is about 0.12 of the frame, about 120 dots per inch. On the Android Emulator, a page with 0.18 of the frame (about a third of the screen) got "Move closer" when the rule used the frame.
  - Sharp: the sharpness is `MIN_SHARPNESS` (0.25) or more, and `RELATIVE_SHARPNESS` (0.8) of the best sharpness of the stable time or more (a short blur from a movement makes some frames less sharp). On the 100 photos of the test set at 640 pixels, the sharp photos give 0.23 to 1.09 (median 0.77; 1 photo below 0.25), and with a 3 × 3 blur a median of 0.26.
- Controller (`capture/application/auto-capture.ts`, `nextAutoCapture`): it fires only when the switch is on, a page job does not run, the detection is on (`isDetecting`), it is armed, and the stability rule is true. It fires one time. After a page job (a capture with the shutter or auto-capture, or an import), it is not armed until the outline was absent for `REARM_ABSENT_MS` (500 ms of frames with no outline) or a corner moved more than `REARM_MOVE` (10 % of the frame diagonal) from its position at the capture. Thus the same page does not give a second photo while the camera stays open in batch mode. While a job runs, the detection is off and no frames come, thus that time does not count as absent. When a job starts, the UI thread can see the job start or the detection stop first. The detection stop keeps the reference of the stability rule (`heldCorners`), thus the two orders give the same disarmed state, also after a cancelled import or a failed capture.
- Start: each time the scan screen gets the focus (when it opens, and after a return from the review screen), the controller starts again (`capture/ui/use-auto-capture.ts`). With an empty batch it starts armed (`NO_AUTO_CAPTURE`). With one page or more in the batch it starts not armed (`AUTO_CAPTURE_AFTER_RETURN`): the page in view can be a page of the batch. The first outline becomes the reference (`needsReference`), and the re-arm rule applies to it: the page is gone for `REARM_ABSENT_MS` without a break, or a corner moves more than `REARM_MOVE`. Auto-capture does not fire before the batch is read.
- Where it runs: on the UI thread. The frame worklet writes each detector result into a shared value (as before), and a `useAnimatedReaction` of Reanimated 4.7.1 (`capture/ui/use-auto-capture.ts`) runs the controller for each new result and for each change of the switch, of the job state, of `isDetecting` and of the view size. Each function of the rule has the `"worklet"` directive. When the controller fires, `scheduleOnRN` of `react-native-worklets` 0.13.0 calls the capture function on the JavaScript thread. This comes some time after the decision: the app can go to the background in that time. Thus the automatic capture checks the gate of the detection again immediately before it takes the photo (`canTakeAutoPhoto` in `capture/application/auto-capture.ts`: camera ready, screen focused, `AppState.currentState` is "active", camera started, no job). The shutter path does not use this check. The JavaScript thread gets the guidance only when it changes. The frame thread does only the detection, as before. A mapper of `useAnimatedReaction` restarts when a function in its closure changes, thus the functions that it calls on the JavaScript thread stay the same (`useCallback`), and the capture function is read from a ref.
- Switch: "Auto-capture" in the top row, with Close and Torch (`accessibilityRole="switch"`, `checked`). The setting is kept in the table `settings` with the key `capture.autoCapture` and the value `on` or `off` (`capture/application/auto-capture-setting.ts`). A new installation, an unknown value or a library that does not open give `AUTO_CAPTURE_AT_START` (`true`, owner decision Q18: on). The switch shows and auto-capture works only after the setting is read. The port is `SettingStore` in `shared/application/settings.ts`; the SQLite adapter is `shared/infrastructure/sqlite-settings.ts` on the library database; the composition root gives `getAutoCaptureSetting` and `setAutoCaptureSetting`.
- Guidance (F16): the controller gives one guidance for the current outline: "Move closer" (small page), "Move left", "Move right", "Move up" or "Move down" (the page is cut at that side of the view: the phone moves to the same side, then the page comes into the view), "Move back" (cut at two opposite sides), and "Hold still" (the switch is on, it is armed and the page fits; also while the frame is not sharp). With no page in view, and with a good page while the switch is off, there is no guidance. The hint pill above the status shows it in the marker colour with the text colour "text on marker" (DESIGN.md). The text scales with the system font size. While the guidance is "Hold still", the edge of the outline is 6 px, not 3 px: the person sees that the photo comes soon.
- Speech (`capture/application/guidance-speech.ts`): while a screen reader is on (`AccessibilityInfo.isScreenReaderEnabled`), `announceForAccessibilityWithOptions` with `{ queue: true }` (`QUEUED_ANNOUNCEMENT`) speaks a guidance only when it changes, after it stayed the same for `SPEECH_SETTLE_MS` (700 ms), and not earlier than `SPEECH_INTERVAL_MS` (2.5 s) after the last spoken guidance. A guidance is not spoken two times in a row, but it is spoken again after a time of 700 ms with no page. The pill is not a live region, so that Android does not speak a guidance two times. After the camera took a photo, the app announces "Page captured." (on iOS in one announcement with "Making your page…", because a second announcement stops the first), also with the queue option. On iOS, the queue option (`UIAccessibilitySpeechAttributeQueueAnnouncement` in React Native 0.88.1) makes the announcement wait until VoiceOver stops what it reads: it does not interrupt VoiceOver. On Android, React Native ignores the options and makes the same announcement as `announceForAccessibility`.
- Not checked by the app: the absolute values (`MIN_SHARPNESS`, `MIN_PAGE_AREA`, `STEADY_MS`, `STEADY_MOVE`) are not calibrated on phones. The sharpness of the frame is not the sharpness of the photo, which comes some time later; the camera focus and the exposure are not read. The confidence limit of Apple Vision comes from still photos on macOS, not from camera frames on an iPhone. The guidance gives one side when the page is cut at two sides that are not opposite (the side where it goes out most).
- Measure: the development route `/dev/outline-check` also shows the sharpness of the last frame, and the `OUTLINE_CHECK` log line has `lastSharpness`.

## Test set

`packages/test-set` is the public set of document photos with marked corners (F41). It has 100 photos from the FairScan dataset, `annotations.json` with the corners of each page, and the check `bun run accuracy`. The check gives the mean intersection over union (IoU) of the detected and the marked quadrilaterals as a percentage. At the repository root, it runs the outline detector of `packages/image-pipeline` (a host build) on the photos. `bun run accuracy:vision` runs the iOS rule (Apple Vision, then the classic detector) with Vision on macOS: an estimate for iOS. `--minimum <percent>` gives exit code 1 when the figure is lower than the figure of the last release.

The app does not depend on this package, thus Metro never bundles the photos. The photos and the annotations are under CC BY-NC-SA 4.0, not under the MIT licence. Refer to `packages/test-set/README.md`.

## Document event log

Each document has an append-only log of typed events: `captured`, `processed`, `encrypted` and `exported`. The types are in `library/domain/document-event.ts`. Only an `exported` event sends a document out of the phone.

The routing slip on the Document screen reads only this log. `library/domain/routing-slip.ts` sorts the events by time and makes one step for each event. `library/application/document-detail.ts` makes the text of each step.

The log is not in the v1 spec. The owner approved it in `docs/proposals/routing-slip-event-log.md`. The table `document_events` holds it. Refer to [Storage schema](#storage-schema).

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

Navigation uses the native components of each system: a native stack and native tabs from Expo Router. The Scan control is a separate button beside the tab bar on iOS and an extended FAB on Android. The scan route is a full-screen modal with its own stack: the camera and the review screen.

## Identity

`brand.json` at the repository root holds the display name, the slug, the URL scheme, the iOS bundle identifier and the Android package. `apps/mobile/app.config.ts` reads it. No other file holds these values.
