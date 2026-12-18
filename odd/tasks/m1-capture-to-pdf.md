# m1-capture-to-pdf

Locator: `odd/tasks/m1-capture-to-pdf.md`. Engram mirror: `odd/m1-capture-to-pdf/tasks`.

## Objective

Milestone M1 of the v1 spec, "Capture to PDF": a person takes or imports photos of a document, the app makes clean pages, and the person saves or shares a PDF. Features F01 to F09, F29, F34, F35, F36.

## Problem and why

After M0 the app has proofs, not a scanner: the Library shows sample data, the scan screen is static, and no page is stored. M1 gives the first complete use: capture, automatic processing, review, export. The storage schema comes first, because each later task writes documents, pages and events.

## Scope

In scope, with the acceptance text of the spec:

| Feature | Acceptance (spec) |
| --- | --- |
| F01 Capture | "Outline updates at 15 fps or more. Auto-capture fires only when the outline is stable and sharp. The switch setting is kept between sessions." |
| F02 Auto processing | "A full-resolution page is ready in 1.5 s or less on a mid-range phone. With no outline found, the app keeps the full photo and shows the manual crop." |
| F03 Filters | "Changing a filter shows the result in 500 ms or less. Original keeps the unprocessed pixels." |
| F04 Batch | "Undo is available for delete. Order in the strip equals order in the PDF." |
| F05 Manual crop | "Corners snap to detected edges. The magnifier is available to the screen reader as an adjustable value." |
| F06 Quality warning | "Warning text says what is wrong and what to do. The user can keep the page." |
| F07 Import | "Imported images go through F02. Imported PDF pages keep their resolution." |
| F08 Export | "With a target size, the output is equal to or less than the target, or the app says it cannot reach it. Export of 10 pages takes 5 s or less without OCR." |
| F09 Share and save | "No storage permission on Android 10 and later. Works with Nextcloud as a document provider." |
| F29 Shadow removal | "The page background is even on the shadow photos of the test set (F41). Text contrast does not decrease." |
| F34 Capture controls | "The default lens is the main lens, not the ultra-wide lens. The lens choice is kept between sessions." |
| F35 Keep the original | "A page edited 10 times has the same quality as a page edited once. Settings show the space that originals use and can delete them." |
| F36 More filters | "The slider shows the result in 500 ms or less. The intensity is kept for each page." |

Not in scope: OCR and search (M2), app lock and widgets (M3), tools and modes (M4), network targets (M5). The capture screen must not block F16 (spoken guidance, and the full flow with a screen reader only).

Not planned yet: the spec asks for a test of `expo-widgets` on Android in M1. It is not in the feature list of M1; the parent decides at the gate (T18) if it moves to M3.

## Constraints

- The owner decisions of M0 stay in force (`odd/tasks/m0-foundations.md`, Q1 to Q11) and the approved storage proposal (`docs/proposals/routing-slip-event-log.md`).
- Each new native package must pass `bun run check:apk` on a release package, and `expo.autolinking.android.buildFromSource` stays `[".*"]`.
- No new permission except the camera. No network use. No model download in the base install except the edge detection model.
- The encrypted database must not use `withExclusiveTransactionAsync()` (it opens a connection without the key).
- Page files are encrypted from the first save, so that no migration is necessary later.
- One writer at a time. The parent does the device checks.

## Decisions

| Decision | Result | Reason |
| --- | --- | --- |
| Delivery strategy | `exception-ok` | Same as M0: the owner pushes to `main` directly, and no pull request flow is in use. The forecast is approximately 7,000 changed lines in 18 tasks. |
| Branch | `feat/m1-capture-to-pdf` from `feat/m0-foundations` (6137856) | M1 builds on unpublished M0 commits. M1 started while the Linux proof of M0 (T3 part 2) ran; the last M0 commits (the Linux result, the gate report) are also on this branch. |
| Review switch | Off (global) | The parent does a spot check for each task, and uses an independent reviewer when the risk assessment is high. |
| Order | Vertical slices | After the schema and the page store, the first slice gives a visible result: import one photo, corrected page, saved document in the Library. |

## Technical unknowns (highest risk first)

- U1 Edge detection on Android. The spec chose an own segmentation model (ExecuTorch in a Nitro frame processor) with a classic contour detector as the required fallback. The owner chose the classic detector first (Q13), so the model is not in M1. Open for a later milestone: the own photo set, the runtime, the release figure. First step: the classic C++ detector in `packages/image-pipeline`, measured with `bun run accuracy` (baseline 39.5 %).
- U2 Camera library. The spec chose VisionCamera V5. Not installed; support for React Native 0.88 and the absence of ML Kit classes must be verified with a spike and `check:apk`.
- U3 Edge detection on iOS: Apple Vision document segmentation (system framework).
- U4 Pipeline additions: EXIF orientation, PNG, safe decoding, temporary file and rename, filters with intensity, blur and glare measures, shadow removal, large sensors (downscale in the pipeline, keep the original).
- U5 PDF writer: own C++ writer in the pipeline; PDFs are made only at export.
- U6 Page file encryption: AES-256-GCM with `react-native-quick-crypto` (spec). Not installed.
- U7 PDF import: PDFKit on iOS and `PdfRenderer` on Android (system code) through a small Expo Module.

## Owner questions

The parent asks one question at a time. The numbers continue from M0.

| ID | Question | Blocks | Answer |
| --- | --- | --- | --- |
| Q12 | What is the default title of a new document before automatic names (F33) exist? | T3 | The date and time, for example "Scan 9 Dec 2026, 14:02". The person can rename it. Answered 2026-12-09. |
| Q13 | Which training data can the Android detection model use? (The FairScan photos are CC BY-NC-SA 4.0.) | T5, T7 | Classic detector first. M1 ships the classic C++ contour detector with no model. We start an own photo set with a free licence, and a model comes later when that set is large enough. The FairScan photos stay for tests only. Answered 2026-12-09. |
| Q14 | Which modes does the camera show in M1? (`DESIGN.md` shows Document, ID card, Book, Receipts; F01 lists no modes.) | T6 | No mode selector. In M1 the camera shows only Document capture. The selector comes in M4, when the other modes work. Answered 2026-12-09. |
| Q15 | What does "imported PDF pages keep their resolution" mean? | T16 | Each PDF page is drawn at 300 dpi (A4 is approximately 2480 x 3508 pixels) with the system PDF code, with no crop and no filter. Answered 2026-12-09. |
| Q16 | What does the closing line of the routing slip say after a share-sheet export? (The app does not know where a share goes.) | T12 | Say what the app can prove. Step: "Shared through the share sheet". Closing line: "The app gave this scan to the share sheet. It does not know where the scan went after that." Answered 2026-12-09. |
| Q18 | Which value does auto-capture start with in a new installation? | T7b | On. The scan screen has a switch and the app keeps the setting. Answered 2026-12-11. |
| Q19 | What does the camera do after it takes a page? (The spec names a "batch/single mode" control but does not say how it works.) | T8 | Batch at the start. The camera stays open after each page and shows the pages in a strip. "Done" opens the review screen. A switch changes to single mode (one page, then the review screen). The app keeps the setting. Answered 2026-12-12. |
| Q20 | What does the app do when it finds no page outline in a photo (F02: "keeps the full photo and shows the manual crop")? | T9b | The mode decides. Single mode: the crop editor opens at once. Batch mode: the camera continues, the page gets a mark in the strip, and the review shows "The app did not find the page edges. Set the crop." with a "Crop" button. Save stays available. Answered 2026-12-13. |
| Q21 | What is "the magnifier as an adjustable value" for a screen reader (F05)? | T9c | Each of the 8 handles is an adjustable control. A swipe up or down moves it by 1 % of the photo. The spoken value gives the position and the edge state, for example "12 % from the left, 9 % from the top. On a detected edge." Answered 2026-12-13. |
| Q22 | What does the Auto filter do? (F03 lists Auto, Colour, Greyscale, Black and white, Original, but does not define Auto. Each new page starts with Auto.) | T10 | Auto measures each page. A page with colour gets Colour (the look of the app before T10: white paper, stronger contrast, colours kept). A page with only dark text gets Greyscale, which gives a smaller file. Auto never selects Black and white, because that filter can remove a light stamp, a pencil line or a photo. Answered 2026-12-13. |
| Q23 | What does the intensity slider (0 to 100 %) do for Colour, Greyscale and Auto? | T10 | 100 % is the look before T10; the slider goes from the photo with no change (0 %) to that look (100 %). New pages start at 100 %; stored pages (`auto`, 1) stay correct with no data change. The same rule applies to Whiteboard and Faded text. Answered 2026-12-13. |
| Q24 | What does the slider do for Black and white? | T10 | It sets the threshold: low keeps only the darkest marks black, high keeps lighter marks also. A new choice starts in the middle. The result is always pure black and white. Answered 2026-12-13. |
| Q25 | Does a retake keep the filter and intensity of the old page? | T10 | Yes. The new photo keeps the filter and the intensity; the crop and the turn reset, because they belong to the old photo. Answered 2026-12-13. |
| Q26 | Does a filter change in the review screen apply to one page or to all pages? | T10.3 | All pages: the filter and the intensity apply to all pages of the open batch. Answered 2026-12-13. |
| Q27 | Which filter does a page get that is added to a batch after a filter change? | T10.3 | The filter and the intensity of the batch. All pages of a batch look the same. A new batch starts at Auto, 100 %. Answered 2026-12-13. |
| Q28 | When the user changes the filter of a saved document, what changes? | T10b | All pages, as in the batch: the filter and the intensity apply to all pages of the document. Crop stays for one page. Answered 2026-12-13. |
| Q29 | What are the export rules of F08 (the spec gives only the option names)? | T11 | Accepted as proposed, 2026-12-14: (1) page size A4, Letter, Fit to image ("Auto" is the same); default Fit to image; on A4 or Letter the image fits inside the paper, centred, no margin; a landscape image gives a landscape page. (2) Small 150 dpi JPEG 60, Medium 200 dpi JPEG 75, High the saved page as it is (JPEG 90, no new encode); default Medium. (3) Target size: a number in MB (0.1 to 100); the app tries the qualities from high to low; when the smallest file is too large, no export and the text "The file cannot be X MB or less. The smallest file is Y MB." (4) JPEG and PNG: one file for each page, no zip. (5) File name: the document title, with `/ \ : * ? " < > \|` changed to "-"; image files add " - <page number>". (6) The last format, size and quality stay on this phone. (7) PDF metadata: the title only. (8) T11 makes the export sheet (from "Share") and writes the files to a temporary folder; T12 sends them. |
| Q30 | What are the share and save rules of F09 (the spec and Q16 do not fix them)? | T12 | Accepted as proposed, 2026-12-14: (1) the export sheet has "Share" (primary) and "Save to folder" in place of "Export"; each makes the files, then opens the share sheet or the folder picker. (2) expo-sharing shares one file only: for JPEG or PNG with more than one page, "Share" is disabled with the line "To share more than one image, save them to a folder." (3) The folder picker opens at the last folder on both systems; the person confirms each time (no direct save after a restart in M1). (4) The folder address stays only in the encrypted settings; the slip and the events keep no folder name or address. (5) Share writes the `exported` event when the share sheet closes (the system gives no completion result); Save writes it only after all files are written; a failure or a cancelled picker writes no event. (6) Slip: share step "Shared through the share sheet" with the Q16 closing line; save step "Saved to a folder that you picked" with the closing line "The app saved this scan to a folder that you picked. It does not know if that folder is on this phone." (7) Library tags "Phone → Share sheet" and "Phone → Folder". (8) One migration adds two fixed routes: share sheet and folder. (9) The export folder is emptied after the share sheet closes, after a save, after a cancel and at each start. (10) The app never replaces a file in the folder (Android numbers it; on iOS the app adds " (2)", " (3)"). |
| Q31 | What are the quality warning rules of F06 (the spec gives no limits, no place and one sample text)? | T13 | Accepted as proposed, 2026-12-14: (1) the check runs after each capture and each photo import, on the page before the filter; not on the live camera; not for imported PDF pages. (2) Before save only: a mark in the batch strip and a warning in the review for that page; a saved document shows no warning. (3) Blur: "The page is not sharp. Hold the phone still and try again." (4) Glare: "Light reflects on the page. Move the phone or the light, then try again." (5) Both: "The page is not sharp and light reflects on it. Hold the phone still, move away from the light, and try again." (6) Actions "Retake" and "Keep page"; Keep page removes the warning from that page for good; a retake measures again; Save stays available. (7) Blur with the existing sharpness code; glare as the part of the page with almost white, flat spots; limits tuned on the 100 test photos and on blurred and glared copies made by code: at most 5 % false warnings on the normal photos, at least 80 % found on the copies; no new photos. (8) A page with no page edges shows that warning first; after the crop, the quality warning shows. |
| Q32 | What are the shadow removal rules of F29 (the spec says only that Auto processing removes the shadow of the hand and the phone and that a switch turns it off for a page)? | T14 | Accepted as proposed, 2026-12-16: (1) new pages (capture, import) start with the switch on; a retake keeps the setting of its page; pages saved before T14 keep off and look the same. (2) Off = the light correction of today, unchanged; on = that correction plus a new shadow step that follows the sharp edge of a hand or phone shadow and ignores glare spots (no dark halo). (3) All filters except Original; with Original the switch does not show (F03). (4) In the filter panel below the slider: a switch "Remove shadows" with the description "Changes only this page."; the preview changes at once; Apply saves the filter for all pages (as now) and the switch for this page only; batch and saved document. (5) The slip step "Cleaned on this phone" shows "Shadows removed" when the step ran on at least one page at save; edits after the save write no event. (6) Pass limits on the 5 shadow photos and on hard-shadow copies made by code (a hand-shaped area 30 to 60 % darker) of the plain pages: (a) with the switch on, the paper level across the page varies by 12 levels or less of 255, and by half or less of the variation with the switch off; (b) the text contrast is never more than 2 % lower than with the switch off; (c) on the T13 glare copies the paper around the spot stays white; if no settings meet them, the parent brings the figures to the owner. (7) The existing limits stay (preview 500 ms or less, full page 1,500 ms or less); the added time is measured on the Pi. |
| Q33 | Two rounds show that no simple method meets the Q32 limits on pages with no paper background (a full-colour magazine page, a dark card, a photo): a shadow and darker print look the same there. What is the scope? | T14 | Accepted as proposed, 2026-12-16: shadow removal works on pages with a paper background; on other pages, on gives the same result as off (within 4 grey levels). The Q32 limits (a) to (d) keep their numbers and apply to pages with a paper background. The parent marks the real shadow photos by eye; for code-made copies a fixed rule on today's output of the page before the added shadow decides (not the method under test). The default stays on. The parent corrects how (a), (b) and (c) are computed so that they measure what the rule says (paper blocks only; the ink level at stroke pixels; paper pixels only for the halo), with no change to the numbers. |
| Q34 | After 3 rounds and a review by Fable, the step is safe (no damage found) and removes hand shadows from text pages, but misses shadows over pictures, coloured areas and cards: limits (a) to (d) fail on the code-made copies. What next? | T14 | Owner choice, 2026-12-16: one short round only to remove the blocky steps at shadow edges, with a parent visual check; then accept the step for M1 with the switch on by default. The missed limits are a known gap for a later milestone, with a check on a physical phone at T18. |
| Q35 | The device check and a full sheet review show damage that the parent missed: with the switch on (the default), the step makes the light-blue sky white and erases title text on 4 magazine-cover photos with no shadow, and leaves a wavy grey line along the soft shadow edge of the form page. What next? | T14 | Owner choice, 2026-12-17: one native round: a group counts as a shadow only when it darkens red, green and blue by the same ratio, and soft shadow edges get a smooth gain. It passes only if the 4 covers do not change and every sheet is clean. If it fails, new pages start with the switch off for M1, with no more rounds. |
| Q36 | What are the capture-control rules of F34 (the spec gives the controls, the main lens by default and a kept lens choice; the camera library has no auto torch and no volume-key function)? | T15 | Accepted as proposed, 2026-12-17: (1) a "Lens" button only when the phone has more than one usable back camera; a list "Main" (the default back camera), "Ultra wide", "Telephoto", "Back camera 2"/"3" for an unknown type; no multi-lens virtual cameras; default Main; the choice is kept, and Main is used when the kept camera is gone. (2) "Light" replaces the torch switch: Off, On, Auto; Off at each camera open; Auto turns the torch on after the live image stays dark for about 1 s and keeps it on until the camera closes or the value changes; hidden with no torch. (3) "Timer": Off, 3 s, 10 s; Off at each camera open; from the shutter and the volume keys, not from auto capture; a large number shows, auto capture waits, the shutter becomes "Cancel timer"; a second press cancels; focus loss or background cancels; exactly one photo at the end. (4) Screen reader: "Photo in 3 seconds." or "Photo in 10 seconds.", then each of the last 3 seconds, "Timer cancelled."; no other guidance during the countdown. (5) Volume keys on the camera screen only, as the shutter (with the timer); one photo for each press, no repeat on a long press, nothing while a photo is in progress; the keys do not change the volume on the camera screen; Android all versions, iOS 17.2 and later (capture-button interface), normal volume on iOS 17.0 and 17.1. (6) The shutter does not move; Light, Timer and Lens go in the existing control row and show their value. (7) The simulators show little (no camera on the iOS Simulator; one back camera and no torch on the Android emulator): the device check covers the timer and, if possible, the volume keys on Android; lenses, light and iOS volume keys go to T18 on a physical phone. |
| Q37 | What are the import rules of F07 (the spec gives photos, files and PDF; Q15 gives the PDF page drawing; Q27/Q28 say that all pages of a batch look the same)? | T16 | Accepted as proposed, 2026-12-17: (1) "Import a photo" becomes "Import": a dialog "Import" with "Photos" (the photo library) and "Files" (images and PDF files); in a retake one image only, no PDF. (2) Photos: up to 50 in one pick, in the selection order; Files: many in one pick, images and PDFs mixed; at most 100 pages in one import; with more, nothing is imported and the app says "These files have 140 pages. Import up to 100 pages at a time." (3) Types: JPEG, PNG, HEIC/HEIF, PDF; the phone converts HEIC/HEIF to JPEG first. (4) PDF pages: 300 dpi with the system PDF code (Q15); a page larger than 16 megapixels is drawn at a lower dpi; no edge detection, no crop, no filter, no quality warning (Q31), shadow removal off. (5) A PDF page always keeps its look: a batch or document filter change does not change it; its filter panel says "PDF pages keep their look."; crop and rotate stay available. (6) New pages go to the end of the open batch in order; a batch can mix camera, photo and PDF pages; in single mode the review opens at the first new page. (7) "Importing page 3 of 12" with "Stop import"; the stop comes after the current page; done pages stay; at the end "3 pages imported." (8) A file that the app cannot open is skipped, the others go on; at the end "11 pages imported. The app could not open 1 file."; a PDF with a password: "This PDF has a password. The app cannot open it." (9) The PDF file is not kept; each drawn page is the encrypted page original; temporary copies are deleted after each import, after a failure or a stop, and at the next start; no upload, no new permission. (10) Information: the decoder gets a hard memory limit of 400 MB; above it "The photo is too large to open." |
| Q38 | What does F35 "Settings show the space that originals use and can delete them" do, and is the document delete (open owner point) part of T17 (the spec gives no texts and does not say what a delete does to later edits)? | T17 | Accepted as proposed, 2026-12-17: (1) Settings get a section "Storage" in place of "No settings yet.": "Original photos" with "48.3 MB. The app uses them to change the crop and the filter of saved pages." (none: "No original photos."); the space is the sum of the original files of saved documents, from the page rows (files that a crash left are not counted); the size uses the existing "x.y MB" form. (2) One button "Delete original photos" deletes the originals of all saved documents; no switch, no delete for each document; new scans keep their originals. (3) A dialog asks first: "Delete original photos?", "Your saved pages stay as they are. After this, you cannot change their crop, filter or rotation. You cannot get the original photos back.", "Keep original photos", "Delete original photos". (4) One database change first (`original_file` NULL), then the files; if the change fails, nothing is deleted: "Original photos deleted. 48.3 MB is free now." / "The original photos were not deleted. Try again." (5) The originals of PDF pages (the drawn pages) are deleted too; their crop and rotation stop. (6) The open batch keeps its originals. (7) After the delete, Crop, Filter and Rotate of those pages are not available, with the hint "Not available. The original photo of this page is deleted.". (8) The document "Delete" in the "More" menu works: "Delete this document?", "The app deletes this document and its 3 pages from the phone. You cannot get them back." (1 page: "its page … it"), "Keep document", "Delete document"; the pages, originals, thumbnails and routing-slip events go with it; then the library opens with "Document deleted."; "Rename" stays without action (later). (9) Discard: no new dialog: the library "Discard" asks, the review Delete has Undo (5 s; it stays with a screen reader; also for the last page), Retake replaces only the chosen page, the camera Close and an old batch keep the pages. Not in T17: a switch to stop keeping originals; the delete of files that a crash left (T18 point). |
| Q39 | How does the M1 gate (T18) run? The spec has no M1 exit list; its gate rules are the performance table (cold start and capture to page 1.5 s or less on a mid-range phone, install 40 MB or less per architecture), "Camera only" permissions, a reproducible F-Droid build, VoiceOver and TalkBack for all core jobs, WCAG 2.2 AA contrast, on the reference devices (a low-end Android phone with 3 GB RAM, a mid-range Android phone, the oldest iPhone for Expo SDK 58). Two rules fail now: the release APK asks for INTERNET, SYSTEM_ALERT_WINDOW, VIBRATE, USE_BIOMETRIC and USE_FINGERPRINT; the 4-ABI APK is 204 MB. | T18 | Accepted as proposed, 2026-12-17: T18.1 release (CAMERA-only release manifest, a permission check in `check:apk`, one APK for each ABI and its size, two clean release builds with `check:apk` and `compare:apk`, no development button in the release, iOS purpose strings, the Android and iOS accuracy figures, all checks); T18.2 the simulator points (accessibility trees and visual points, fixes in small tasks); T18.3 the owner's phones (a MacBook child installs a release build by USB, the iPhone with the owner's Apple ID signing in Xcode once; the owner runs a short hands-on checklist and sends the results); T18.4 the gate report (it passes only when each rule passes or the owner accepts the gap). Decisions: (1) the expo-widgets test moves to M3; (2) Rename, Sign and Text are hidden until their feature exists; (3) the Android detector figure 43.6 % (iOS 82.7 %) is the M1 baseline, later releases must not go lower (F41); (4) accepted M1 gaps, listed in the gate report: the F29 shadow limits (switch off by default), no warning for a glare spot above 10 %, crash-gap files stay, EXIF stays in the encrypted originals (never exported); (5) the F-Droid review of the CameraX and OpenSSL libraries is a note in the gate report. |
| Q40a | The review of the branch (high risk, 14,358 lines since `90aa45d`) stops before START with `managed_assets_outdated`; its continuation `gentle-ai sync --agent claude-code` can change Claude Code files and permissions on the Pi, and its dry run lists no files. Run it? | T18.1b | "Run the sync (Recommended)", 2026-12-18: one sync run by a child, then the review preflight again; any consent question goes to the owner. |
| Q40 | All one-ABI release APKs are above the spec size rule "Install size without optional models: 40 MB or less per architecture" (arm64 70.6 MB). Options: A compress the native libraries (37.0 MB measured, phone storage about 86.7 MB), B also compress the dex (about 30.7 MB), C remove QuickCrypto (61.2 MB), D no change in M1. | T18.1 | "A. Compress native libs (Recommended)", 2026-12-18: `expo-build-properties` `android.useLegacyPackaging: true`; T18.1c proves the size and the reproducible build and measures a stripped iOS archive; the gate report gives the APK size and the phone storage figure. |
| Q41 | T18.2 iOS decisions: 1 the export size field shows the help line and the error, both red #FF383C (3.2:1 on the sheet); 2 "Undo" has the colour and weight of "Page deleted."; 3 the camera strip does not scroll to a new page; 4 "Move left" and "Move right" in the review header look like page arrows (Android: the same icon as "Back to camera"). | T18.2 | "Accept all (Recommended)", 2026-12-18: 1 only the error line shows; red text #D70015 in light mode, dark mode keeps the HeroUI red if it reaches 4.5:1, else #FF6961; 2 "Undo" in the accent green #1D7A45, semibold; 3 the strip scrolls to the newest page when a page is added, with no animation under "Reduce motion"; 4 the two move buttons go to the action row after Delete, with icon and text; the header keeps Back and the page title. |
| Q42 | T18.2 Android decisions: 1 P10 a crop handle drag near the left edge starts the Android back gesture (A: a native gesture-exclusion module; B: a wider photo margin); 2 P18 the automatic return to the camera after the last delete can add to a system back and close the scan screen; 3 P17 the warning Alert title #A77520 on #EFF6ED is 3.66:1. | T18.2 | "Accept all, wider margin", 2026-12-18: 1 B, the crop photo margin goes from 24 to about 56 pt on both systems, no native code; 2 no automatic return: the review shows "There are no pages to review." with "Back to camera", a back during the Undo time still commits the delete; 3 a darker amber, about #8A5300, in light mode; dark mode keeps the HeroUI colour if it reaches 4.5:1. |
| Q43 | T18.2 recheck: 1 R15 with the 56-pt crop margin a drag from 29 dp still starts the Android back gesture (33 and 40 dp work); 2 R6 on Android the action icons are missing for about 0.4 s and the thumbnails are white for about 0.1 s after "Apply to all pages"; 3 R7 the TalkBack order of the thumbnails does not follow the screen after a move. | T18.2 | "Accept all (Recommended)", 2026-12-18: 1 keep 56 pt; the gate report records the limit (a touch 27 dp or more off the handle circle, toward the edge, starts the back gesture); 2 accepted for M1, listed in the gate report; 3 fix the TalkBack order and check it on the emulator. |

## Tasks

- [x] T1 Storage schema v1 with migrations: `documents`, `pages`, `document_events`, `routes`, `settings`; SQLite adapters for the document repository and the event log; one transaction for an event and its column. Route: one writer. Test first: repository, append-only log, `route_id` rule. Device check: the schema on the two devices.
- [x] T2 Encrypted page store: AES-256-GCM files behind a port. Depends on T1. Route: one writer. Test first: wrong key, one nonce for each file. Device check.
- [x] T3 First vertical slice: import one photo, full-frame quadrilateral, processed page, saved document, visible in the Library with a thumbnail. Events `captured`, `processed`, `encrypted`. The composition root changes from sample data to SQLite. Depends on T1, T2, Q12. Route: one writer. Test first: the save-document use case. Device check.
- [x] T4 Pipeline hardening: EXIF, PNG, temporary file and rename, large-sensor limit and downscale. No dependency. Route: one writer. Test first: C++ host tests. Device check (time).
- [x] T5 Classic C++ edge detector and the host accuracy harness; the "no outline, show manual crop" flag (F02). Depends on T4, Q13. Route: one writer. Test first: synthetic quadrilaterals.
- [x] T6 Camera spike, then the capture screen: preview, shutter, torch, `check:apk`. Depends on T3, Q14. Route: one writer. No test first for the native and visual part (exception recorded here). Device check.
- [x] T7a Live outline at 15 fps or more: the frame path, the outline on the camera view, Vision on iOS for frames. Depends on T5, T6. Route: one writer. Test first: the frame mapping and the hold rule. Device check.
- [x] T7b Auto-capture with a stability rule, the kept switch; spoken state for the screen reader. Depends on T7a, Q18. Route: one writer. Test first: the stability rule. Device check.
- [x] T7c Apple Vision on iOS for the still photo, with a confidence limit for frames and photos; the iOS accuracy figure. Depends on T7a. Route: one writer. Test first: the choice between a Vision result and "no outline". Device check needs a physical iPhone.
- [x] T8a Batch: a draft document for the open batch (migration 2), the thumbnail strip on the camera, a review screen with Save, the batch and single mode switch (Q19), the offer of an interrupted batch in the Library, the auto-capture rule after a return to the camera. Depends on T7, Q19. Route: one writer. Test first: the batch use cases, the SQLite draft rules. Device check.
- [x] T8b Review actions: retake, rotate, delete with undo, move buttons and screen reader actions for the order. Depends on T8a. Route: one writer. Test first: the batch reducer, the rotation of the crop corners. Device check.
- [x] T8c Long-press and drag to reorder in the strip. Depends on T8b. Route: one writer. Test first: the index after a drag. Device check on the two systems.
- [x] T9a Crop data and rules: the native `prepareCrop` method (display copy, source size, line segments of the detector), the pure rules for a corner move, an edge move, the snap and the screen to source mapping with rotation (F05). Depends on T8. Route: one writer (delegated; more than 2 non-trivial files). Test first: C++ segments, snap mathematics, convex rule, mapping.
- [x] T9b Crop editor for a page of the batch: the screen with 8 handles, "Crop" in the review, Apply (the page is made again from the original), the path for a page with no outline (F02, Q20). Depends on T9a, Q20. Route: one writer (delegated). Test first: the crop use case, the review state. Device check on the two systems.
- [x] T9c Magnifier and screen reader values for the crop editor (F05, Q21). Depends on T9b, Q21. Route: one writer (delegated). Test first: the value text, the steps, the edge announcement. Device check with VoiceOver and TalkBack.
- [x] T10 Filters (F03, F36) with intensity for each page; render again from the original (F35). Depends on T4, T8. Route: one writer. Test first: the 10-edit quality test. Device check (500 ms).
- [x] T10b Crop and filter for a page of a saved document (F35): a storage port that replaces a page of a saved document, a page selection on the document screen, the "Crop" and "Filter" buttons of the document screen. Depends on T9b, T10. Route: one writer. Test first: the storage rule, the use cases. Device check.
- [x] T11 PDF writer and export (F08): sizes, quality, target size, JPEG and PNG. Depends on T4. Route: one writer. Test first. Device check (10 pages in 5 s).
- [x] T12 Share and save (F09): share sheet, folder picker, last folder kept, temporary folder cleanup; the `exported` event only on success; a fixed `routes` row for the share sheet in a new migration. Depends on T11, Q16. Route: one writer. Test first: the event rule. Device check (a document provider).
- [x] T13 Quality warning (F06): blur and glare measures, warning text. Depends on T4, T8. Route: one writer. Test first. Device check.
- [x] T14 Shadow removal (F29) with a switch for each page. Depends on T10. Route: one writer. Test first: an evenness measure on the shadow photos. Device check. Done 2026-12-17: the round-4 step (paper pages only, Q33), the switch "Remove shadows" for each page, off by default for new pages (Q35); known gaps under Q34 and Q35.
- [x] T15 Capture controls (F34): volume key, lens list (main lens by default, kept), automatic torch, timer. Depends on T7. Route: one writer. Test first: the lens choice. Device check (a physical phone for the volume key). Done 2026-12-17: T15.1 `f7a0fdc`, T15.2 `f21e58b`, T15.3 `c485b01`, fixes `a70cc22` and `a425e6a`. Native build on both systems; device check on the Android emulator (timer, volume keys) and iOS start; the physical-phone points are in the T18 points from T15.
- [x] T16 Import from the photo library, files and PDF (F07); a memory limit for the decoder's allocator (see T4, known limits). Depends on T3, Q15. Route: one writer. Test first. Device check. Done 2026-12-17: T16.1 `2142ba4`, T16.2 `df0bc00`, T16.3 `c7eb096`, T16.4 `1e3a256` (with a parent fix of the iOS PDF drawing scale). Native build on both systems; device check on the iOS Simulator and the Android emulator at `116c905`: all checks pass; the open points are in the T18 points from T16.
- [x] T17 Settings: the space that originals use and a delete action (F35); confirm before unsaved pages are discarded. Depends on T10. Route: parent inline. Test first. Device check. Done 2026-12-17 (rules Q38; route changed to delegated direct, two Codex writers): T17.1 `0ee5adb`, T17.2 `59ee010`; the document delete (open owner point) is included. Device check on the iOS Simulator and the Android emulator with Metro at `90123f9`: all checks pass; the open points are in the T18 points from T17.
- [ ] T18 M1 gate: accuracy figure, times on physical phones, `check:apk` on the release package, the flow with a screen reader. Route: parent.

## Acceptance criteria

- Each feature in the scope table meets its acceptance text, with the evidence recorded here.
- `bun run accuracy` gives a figure for the Android detector and for the iOS detector, and the figure is in the gate report.
- A release package passes `bun run check:apk` and `bun run compare:apk` (two builds).
- Lint, format check, type check and tests pass from the root.
- The release manifest has no permission except the camera.

## Risks to the M0 results

- F-Droid proof: a camera or model package can bring ML Kit or Google Play Services classes, or a binary from a repository that the policy does not permit. Check: `check:apk` in T6 and for each new native package.
- Page time: detection, EXIF, encryption and the write of the original add to the 1.5 s. The M0 figures come from a simulator and an emulator. Check: a full capture-to-saved-page time, and a mid-range physical Android phone at T18.
- Privacy: a package can add a permission or a download. Check: the permissions of the merged release manifest at each new dependency.

## Progress and evidence

### T1 Storage schema v1 (done 2026-12-09)

Route: one writer (delegated), one independent reviewer (the assessment was high: untracked files), then one writer for the corrections. Commits: e819e39 (transaction queue), f7b3c1b (schema and migration runner), 9ba09af (SQLite adapters), 6f0c065 (storage check item), 53487e0 (architecture text).

Result:

- Schema version 1 in `apps/mobile/src/shared/infrastructure/migrations.ts`. All tables are `STRICT`: `routes`, `documents`, `pages`, `document_events`, `settings`. The version is in `PRAGMA user_version`.
- `document_events` is append-only: two triggers refuse UPDATE and DELETE, and `recursive_triggers` is on so that `INSERT OR REPLACE` is also refused. A delete of a document still removes its events (cascade).
- `migrate()` turns foreign keys off while migrations run, runs `foreign_key_check` in each migration transaction, and turns foreign keys on at the end. A later table rebuild keeps the child rows.
- One queue for each connection (`sql-transaction.ts`): `inTransaction` for each write, `inQueue` for each read and PRAGMA. The task gets a handle with no transaction method, so a nested transaction is not possible through the handle.
- `DocumentStore.create` writes the document, its pages and its first events in one transaction. `EventRecorder.append` of an `exported` event sets `route_id` in the same transaction.

Differences from the spec text, accepted by the review: no `page_count` column (a subquery gives it), no `updated_at`, `deleted_at` or `folder_id` (each can come with `ADD COLUMN`), new `filter_intensity` and `remove_shadows` (F36, F29), JSON checks on `crop_quad` and `payload_json`.

Decisions for later tasks:

- `route_id` stays `ON DELETE RESTRICT`. In M5, a route is hidden with a new `archived_at` column, not deleted.
- `UNIQUE(document_id, position)` stays. A reorder (T8) uses two passes in one transaction: negative positions first, then the final ones.
- No thumbnail column. A thumbnail is a file made from the first page.
- A share-sheet export needs a fixed `routes` row (T12, Q16).

Evidence:

- `bun test` in `apps/mobile`: 117 pass, 0 fail. Root `test`, `lint`, `typecheck`, `format:check`: pass.
- Device check after the corrections: `devicescan://dev/storage-check` gives 6 of 6 on the iOS Simulator and on the Android Emulator. The schema item reads version 1, foreign keys on and recursive triggers on from the SQLCipher connection, and proves that an UPDATE of an event is refused.
- Review: no blocking defect; 4 corrections and 5 small items, all applied test-first.

Known limits (accepted):

- If two `migrate()` calls run at the same time and one fails, the other can run a later migration with foreign keys on. The app calls `migrate()` one time after the open.
- In expo-sqlite, a failed `ROLLBACK` can hide the first error.
- No lint rule stops production code from an import of `shared/test-support`; Metro fails at bundle time.

### T2 Encrypted page store (done 2026-12-09)

Route: one writer (delegated), one independent reviewer (the assessment was high: untracked files), one writer for the corrections; the parent changed two mock lines in `composition-root.test.ts`. Commits: see `git log` for `chore(mobile): add react-native-quick-crypto` to `docs(fdroid): list the prebuilt openssl libraries`.

Result:

- `react-native-quick-crypto` 1.1.10 and `react-native-quick-base64` 3.0.3. No config plugin and no global polyfill.
- File format version 1: `0x01` | 12-byte random nonce | ciphertext | 16-byte GCM tag. The version byte is the additional authenticated data.
- Key: HKDF-SHA256 of the data key (the key that also opens the database), empty salt, info `page-files/v1`, 32 bytes. No second secret in the key store.
- `PageFiles` port: `write`, `read`, `remove`, `removeTemporaryFiles`. Page files are write-once: a new version of a page gets a new name, the database keeps that name, and the caller removes the old file after the commit. A write goes to a unique temporary file and then moves to its name; the move refuses a target that exists.
- Guarantees: after an app crash, a name has the complete file or no file, and a temporary file can stay. A power loss is not covered (`expo-file-system` 58 has no fsync). A damaged file fails on read because of the GCM tag.

For later tasks:

- T3 calls `removeTemporaryFiles()` at the app start, before a write.
- T10 (render again) and T8 write each new version with a new name.
- T11 (export) measures memory in a loop over many pages: a 20 MB page needs approximately 60 to 80 MB at the peak.

Evidence:

- `bun test` in `apps/mobile`: 160 pass, 0 fail. Root `test`, `lint`, `typecheck`, `format:check`: pass.
- Device check, `devicescan://dev/storage-check`: 7 of 7 on the two devices. The new item runs test case 16 of the GCM specification through the device cipher, writes two files and compares their nonces, proves that the plain bytes are not on disk and that a wrong key is refused. Times for 5 MB: iOS Simulator 35 ms write and 9 ms read; Android Emulator 111 ms write and 61 ms read.
- Release package (macOS, four ABIs): `bun run check:apk` gives 0 findings (1,339 entries, 9,126 classes). The package grew from 137 MB to 173 MB: `libQuickCrypto.so` is 9.4 MB for arm64-v8a.
- Review: no blocking defect; 5 corrections, all applied test-first. Mutations of the AAD and of the plain-bytes offset now fail tests.

F-Droid facts:

- Android links a second prebuilt OpenSSL from Maven Central: `io.github.ronickg:openssl-static:3.6.2-3` (quick-crypto), in addition to `io.github.ronickg:openssl:3.3.2-1` (SQLCipher). The M0 decision stays: keep the Maven Central libraries; a source build is an option if an F-Droid reviewer asks. `fdroid/README.md` lists the two libraries.
- On iOS, `pod install` downloads a prebuilt OpenSSL xcframework from the quick-crypto GitHub releases and checks a pinned SHA-256.

Known limits (accepted):

- The concurrency guarantee of a write holds for one JavaScript runtime only. A share extension that writes page files is not covered.
- `removeTemporaryFiles()` and the folder list are not proved on a device yet; T3 does that.
- The package size increase (approximately 9 MB for each ABI) goes to the gate report.

### T4 Pipeline hardening (done 2026-12-09)

Route: one writer (delegated), one independent reviewer (the assessment was high: untracked files; the inputs are untrusted), one writer for the corrections. Commits: `feat(image-pipeline): harden the decode and add resize`, `feat(imaging): add the thumbnail and the turned photo to the pipeline check`, `docs(architecture): describe the pipeline limits`.

Result:

- EXIF orientation (1 to 8) from the JPEG APP1 segment, applied after the decode. The corners that a caller gives are in the upright photo.
- Outputs carry no metadata: stb_image_write writes only a JFIF APP0 segment, and a test proves that a source with EXIF, XMP and a comment gives an output with none of them.
- PNG input (8-bit and 16-bit, with alpha put on white).
- Atomic output: a temporary file with a random name in the output folder, then a rename. An app crash leaves the old file or the new file; a left-over `*.tmp` file can stay; a power loss is not covered (no fsync). Callers write to a temporary folder that the app empties at each start (T3).
- Limits: 64 megapixels from the header (hard limit, M0); a decode memory estimate from the header with a budget of 400 MB (refused with "The photo is too large to open."); a JPEG output edge of 65,535 pixels at most; a working limit of 16 megapixels (area-average downscale before the rotation and the perspective step; the corners scale too). A 12-megapixel photo is not downscaled.
- One heavy job at a time in the process (a mutex around `process`, `resize` and `writeTestPhoto`).
- New in the Nitro spec: `resize(inputPath, outputPath, maxEdge)` for thumbnails, `writeTestPhoto(path, orientation)`, and the source and working sizes in the result of `process`.
- New script `test:native:asan` in `packages/image-pipeline` (address and undefined-behaviour sanitizers).

Evidence:

- `bun run test:native` and `test:native:asan`: all checks pass. `bun test` in `apps/mobile`: 164 pass, 0 fail. Root `test`, `lint`, `typecheck`, `format:check`: pass.
- Review: no blocking defect and no memory-safety defect. Fuzz runs under the sanitizers: 2,000,000 cases on the EXIF reader and 120,000 on the decode paths, 0 reports. 6 corrections, all applied; the two mutations that passed the first tests (an over-read in the EXIF reader, a write with no temporary file) now fail tests.
- Device check, `devicescan://dev/pipeline-check`, with the host under heavy load from the Linux build (load average 37), so the times are an upper limit: iOS Simulator page median 234 ms and maximum 298 ms, thumbnail (400 pixels) median 72 ms; Android Emulator page median 418 ms and maximum 695 ms, thumbnail median 132 ms. Limit: 1,500 ms. The photo with EXIF orientation 6 gives an upright page that is the same as the first page on the two devices (examined on screenshots).

Known limits:

- A specially made PNG whose compressed data gives more bytes than its header needs can make the decoder use much more memory than the estimate. The system can then stop the app; no data is lost. Correction planned in T16 (an allocator with a limit for the decoder).
- HEIC is not supported. T3 and T16 must get a JPEG from the system picker.
- The ICC colour profile of a photo is not kept (a Display P3 photo can look slightly flat). The orientation of a PNG `eXIf` chunk is ignored.
- An interlaced 16-bit PNG with alpha of 12 megapixels and more than approximately 55 MB is refused by the memory budget.
- `decodeMs` now includes the downscale and the rotation.

### T3 First vertical slice (done 2026-12-09)

Route: one writer (delegated), one independent reviewer (the assessment was high: untracked files), one writer for the corrections; the parent corrected one text and the ignore rules inline. Commits: `feat(image-pipeline): add photoSize`, `feat(imaging): add photo size and the work folder`, `chore(mobile): add expo-image-picker without camera entries`, `feat(backup): exclude library folders from the ios backup`, `feat(library): read documents and thumbnails from sqlite`, `feat(capture): import a photo into the library`, `docs(architecture): describe the import slice`.

Result:

- "Import a photo" on the scan screen opens the system photo picker (`expo-image-picker` 58, no permission prompt, one photo, `quality: 1`, `exif: false`). The use case `importPhoto` reads the photo size, makes the page (full-frame quadrilateral) and a 400-pixel thumbnail, writes three encrypted page files (original, page, thumbnail), then writes the document, the page and the events `captured`, `processed`, `encrypted` in one transaction. On a failure it removes the files that it wrote.
- The composition root uses SQLite (`library.db`); the sample library is removed. `startApp()` runs one time: clean-up of the plain folders, backup exclusion, then the database opens and migrates.
- Plain files: the work folder and the picker folder `cache/ImagePicker` are emptied at each start; a failed move removes the source.
- iOS backup (Q9): a local Expo module `apps/mobile/modules/backup-exclusion` (Swift, Apple only) sets `isExcludedFromBackup` on `Documents/SQLite` and `Documents/pages` before the database opens. A failure stops the start.
- Android backup (Q9): `allowBackup` is `false`; the data extraction rules of the `expo-secure-store` plugin include only shared preferences in a device-to-device transfer, so the database and the page files are not copied.
- Slip text says only what occurred: "Imported" (the `captured` payload has `source: "camera" | "import"`), "Cleaned on this phone" (`wordsFound` is optional and absent until M2), "Encrypted on this phone" with "The key stays on this phone". `removeShadows` is `false` until T14.
- The Library shows thumbnails and the document screen shows the page from memory (`data:` URI, in-memory caches of 60 thumbnails and 3 pages); no plain bytes go to disk.
- Android manifest: the plugin `with-no-image-picker-extras.js` removes the Google Play services `ModuleDependencies` service and the camera `<queries>` that the picker package adds. CAMERA, storage and RECORD_AUDIO permissions are blocked.
- The ignore rules now cover only `apps/mobile/ios` and `apps/mobile/android` (the old rules hid the `ios` folder of the new module).

Evidence:

- `bun run test`: 209 + 14 + 31 pass, 0 fail. `lint`, `typecheck`, `format:check`: pass. RED was seen for the slip text, the payload fields, the start order, the picker folder, the failed move and the storage-check item.
- Review: 2 blocking defects (iOS backup, false "read / 0 words" event) and 9 items; all corrected in one pass. 16 of 21 mutations were killed at the review; tests were added for 3 of the 5 that survived (page size from `process`, slow clean-up before the database opens, picker options).
- Device check, iOS Simulator and Android Emulator: import gives a document with the page image, the three slip steps and a Library row with a thumbnail; rows stay after a relaunch; cancel returns to the scan screen; storage check 8 of 8 ("2 of 2 folders excluded" on iOS, and the flag was read from the two folders on disk); `cache/ImagePicker` is empty after an import; labels "Import a photo" and "Scan" are read.
- Release package (174 MB): `check:apk` 0 findings. Permissions: INTERNET, SYSTEM_ALERT_WINDOW, VIBRATE, USE_BIOMETRIC, USE_FINGERPRINT; no camera, storage or audio permission. No camera query and no Google Play services entry in the manifest. Remaining picker entries: two crop activities and two file providers (not exported).

Known limits:

- An Android HEIC photo is refused with the "unsupported" message (the Android picker gives the original format). Planned in T16.
- A crash between the page-file writes and the database write leaves encrypted files with no row. No sweep yet.
- The encrypted original keeps its EXIF data. T11 must not export the original as it is.
- The scan screen still shows the static camera mock (replaced in T6). The Rename item does nothing yet.
- Not tested: the `library` failure reason in the composition root; VoiceOver and TalkBack were checked through the accessibility tree, not by ear.

Points for the M1 gate (T18):

- The Android device-transfer exclusion comes from the `expo-secure-store` plugin defaults. Check the data extraction rules in the release package.
- The release manifest has the INTERNET permission (from the app template). No code uses the network before M5 (routes). Decide if a release before M5 must remove it.
- App Store upload: the binary references camera and photo APIs with no purpose strings (possible ITMS-90683). Not verified.

### T5 Classic edge detector (done 2026-12-10)

Route: one writer (delegated), one independent reviewer (the assessment was high: untracked files; the inputs are untrusted), one writer for the corrections, then one writer for a time defect that the device check found (two decodes). The parent removed the unused `photoSize` Nitro method inline. A first start of the correction pass stopped when the account's usage credits ran out; the parent restored the reviewed source before the second start. Commits: `feat(image-pipeline): add the classic page detector`, `test(test-set): measure the detector accuracy`, `feat(imaging): detect the page in the process call`, `feat(capture): crop imported photos to the detected page`, `docs(architecture): describe the page detector`.

Result:

- Detector core `cpp/core/detect.{hpp,cpp}` (no new dependency): a gray working image of 384 pixels or less, blur, Sobel gradients, thin edges above max(10, 3 x the median gradient), a Hough transform (40 lines at most), quadrilaterals from two pairs of opposite lines (convex, corner angles 40 to 140 degrees, not on the image border, 8 % of the image or more), a score from the edge support of the weakest side with one polarity for all four sides, a sub-pixel refit of each side, and "not found" below a confidence of 0.8. The core reads no file, so T7 can use it on camera frames.
- `process(inputPath, corners | undefined, outputPath)`: with no corners it detects on a preview of the photo that it already decoded (one decode) and makes the page in the outline, or in the full photo when no outline is found. The result gives the corners, the confidence and the detection time. With caller corners (manual crop, T9) it does not detect. The separate `detect` and `photoSize` Nitro methods are removed.
- `importPhoto` makes one `process` call. With no outline, the page keeps the full photo and has `noOutlineFound: true` in the `pages.crop_quad` JSON (no migration; T9 reads it to open the manual crop). The events and the slip text did not change.
- Host harness: `bun run accuracy` builds `cpp/tools/detect-photos.cpp`, runs it on the 100 photos and prints the figures.
- The pipeline check measures the same call as the import and compares the outline with the known corners ("Outline correct" is part of the pass).

Accuracy (100 FairScan photos, IoU 0.9 or more is correct):

- 43 correct, 54 with no outline, 3 wrong. Set figure 43.6 % (no outline counts as 0); with the full photo for no outline (as the app does) 64.3 %. Halves: 20 / 28 / 2 and 23 / 26 / 1.
- By category: plain 50.9 %, shadow 19.7 %, book 18.4 %, receipt 19.5 %.
- About 16 changes were tested by the reviewer and the correction writer (more lines, lower thresholds, other gray channels, region growing, weak-edge support, a search for the fourth side, contrast checks). None gave a clear safe gain. The only one inside the limit of 5 wrong outlines gives 46 / 49 / 5 and was not applied, because a wrong outline is worse than no outline.
- Cause: 29 good candidates are refused only by the confidence rule, and their weak side looks the same as the sides of wrong candidates; missing sides come from the global edge threshold on textured backgrounds. The wrong outlines are confusions of a printed box or a frame with the page.
- The constants were tuned on the same 100 photos, so the figure is an in-sample figure.

Evidence:

- `bun run test`: 220 + 14 + 41 pass, 0 fail. `test:native` and `test:native:asan`: all checks pass. `lint`, `typecheck`, `format:check`: pass.
- Review: no blocking defect; 3,000 fuzz images under the sanitizers with 0 failures; the corners give a correct page for the 8 EXIF orientations and for a 25 MP photo; the harness reads only the detector output and the annotations. 4 items corrected (3 missing tests, each proved by a mutation, and the dev-screen check).
- Device check: a real photo with a clear page is cropped and straightened on the iOS Simulator and the Android Emulator; a photo with no clear page stays as the full photo. Pipeline check with one decode: iOS total median 149 ms (was 434 ms with two decodes), detection 1.7 ms; Android detection 4 to 8 ms, total median 605, 712 and 1,365 ms in three runs with a host load near 29 (one run had a maximum of 2,266 ms). The Android Emulator times are not stable under this load.

Known limits:

- The classic detector finds less than half of the pages of the test set. For Android, a real gain needs the segmentation model that Q13 moved to a later milestone. iOS uses Apple Vision from T7.
- The page time on Android must be measured on a physical mid-range phone (T18). The emulator runs under host load went above 1,500 ms two times.
- The core `photoSize` function stays (tests only); no app code calls it.

### T6 Camera capture (done 2026-12-10)

Route: one writer (delegated; started again after a server restart stopped the first run), one independent reviewer (the assessment was high: untracked files), one writer for the corrections. Then the parent corrected two defects that the device check found (inline, small). Commits: 3baae6e (library, permission, manifest plugin), d08958c (capture), 2a63d7f (architecture document).

Result:

- Library: `react-native-vision-camera` 5.2.5 with `react-native-nitro-image` 0.15.2 (the camera library needs it to build). It builds on React Native 0.88.1 and Expo SDK 58. Version 5 has no Expo config plugin: `app.config.ts` adds the CAMERA permission and the iOS purpose text "DeviceScan uses the camera to scan your documents. Photos stay on this phone.". The code scanner is a separate package that uses ML Kit; it is not installed, and a test refuses it.
- Android manifest: `plugins/with-no-camera-extras.js` removes the microphone `uses-feature`, `uses-library androidx.camera.extensions.impl`, the `<queries>` intent `VENDOR_ACTION`, and, in the release package only, the ACCESS_NETWORK_STATE permission (from `androidx.media3`, through the video part of CameraX). The disabled CameraX service `MetadataHolderService` stays (CameraX reads its default configuration from it).
- Scan screen: preview of the main back camera (the default back camera of the library; a ranking is the fallback), one shutter, a torch switch (off at the start, off again when the camera stops or the screen is hidden, absent with no torch), "Close" and "Import a photo". The mock elements are removed. The photo is about 12 MP (chosen for speed; the pipeline makes a photo of more than 16 MP smaller).
- A capture uses the import path with `source: "camera"`: events `captured`, `processed`, `encrypted`, then the document opens. One job runs at a time (`capture/application/page-jobs.ts`), and a job that ends after the screen closed does not navigate.
- States (`capture/application/scan-camera.ts`): not asked, denied ("Open Settings"), restricted, no back camera, failed, ready. "Import a photo" is available in each state.
- Plain files: the camera writes `tmp/<UUID>.jpeg` (iOS) or `VisionCamera_<n>.jpg` in the cache folder (Android). The app moves the photo to the work folder, removes it on each failure, removes the camera files after a failed capture, and removes them at app start.
- Prebuilt libraries from CameraX `camera-core` (Google Maven, Apache License 2.0): `libimage_processing_util_jni.so`, `libsurface_util_jni.so`. `fdroid/README.md` names them.

Evidence:

- `bun run test`: 277 + 14 + 41 pass, 0 fail. `lint`, `typecheck`, `format:check`: pass. Test first for the camera import, the state logic, the page jobs, the lens choice, the adapter options and the clean-up of camera files (each seen RED). The native and visual parts have no test first (accepted exception).
- Review: no blocking defect. 10 of 14 mutations were caught. 3 items corrected: the lens ranking could choose an ultra-wide or telephoto camera on Android (physical lenses of a logical camera have the type `unknown`); the text "This device has no camera." was not always true; the one-job rule and the mounted rule had no test. The correction pass also added the torch tests and the clean-up after a failed capture.
- Device check, Android Emulator (debug package): the permission request on the first open; the first refusal ("Allow the camera"), the second refusal ("Open Settings", which opens the system settings); the preview; two fast shutter taps gave one document with the steps "Captured", "Cleaned on this phone", "Encrypted on this phone"; no `VisionCamera_*` file and an empty work folder after the capture; the camera closes in the background and starts again.
- Device check, iOS Simulator: the permission alert shows the purpose text; the denied state; with the permission, "This device has no back camera." and "Import a photo".
- Two defects found by the device check and corrected: (1) `ACCESS_NETWORK_STATE` in `android.blockedPermissions` also removed it from the debug package, and the Expo development launcher stopped at start (`SecurityException`); the removal is now in the manifest of the `release` build type. (2) On a device with no flash unit, the screen sent the torch command "off", CameraX threw "No flash unit", and the screen showed the failed state; the view now gets no torch command with no torch (`torchModeFor`, with a test).
- Release package (203,620,143 bytes; T5: 174,355,220): `check:apk` 0 findings (1,379 entries, 11,184 classes). Permissions: CAMERA, INTERNET, SYSTEM_ALERT_WINDOW, VIBRATE, USE_BIOMETRIC, USE_FINGERPRINT and the app's own receiver permission; CAMERA is the only new one. 0 manifest lines for `VENDOR_ACTION`, `extensions.impl`, the microphone feature or `gms`. The release package was installed on the Android Emulator and took a picture (document made, no crash).
- iOS: the debug build compiles and runs on the simulator. No iOS release build.

Plan for camera frames (T7), verified in the library source but not built: `react-native-vision-camera-worklets` 5.2.5 with `react-native-worklets` (0.13.0 is installed); `useFrameOutput` with the `yuv` pixel format; the Y plane goes to a Nitro object. Risks: the worklets package is not proved on React Native 0.88; a frame reaches Swift and Kotlin code only, so the C++ pipeline needs connecting code on each platform.

Known limits and points for the M1 gate (T18):

- Not checked on a device: the torch switch (the emulator has no flash unit), leaving the screen during processing (tests only), the lens choice on a phone with more than one back camera, VoiceOver and TalkBack speech (only the accessibility tree was read). A physical phone is necessary.
- The strip "Goes to your Paperless-ngx" on the scan screen is sample data from the design. It is not true before the routes exist. Decide its text for a release before the routes milestone.
- `check:apk` does not check permissions or manifest entries, and `tools:node="remove"` on an absent element does nothing. An allow-list of permissions in `check:apk` would catch a new permission from a dependency.
- The stored original keeps the EXIF data of the camera (make, model, time; no location). It is encrypted. Remove the EXIF data before an export of originals, if that export comes.
- The camera stays active while a page is processed. Measure the 1.5 s page time with the camera on (T18).
- The release package grew by about 29 MB.
- The F-Droid review must confirm the two prebuilt CameraX libraries.
- On the iOS Simulator the app asks for the camera permission before it finds that there is no back camera.

### T7a Live outline (done 2026-12-10)

Route: one writer (delegated), one independent reviewer (the assessment was high: untracked files), one writer for the corrections, then the parent device check. Trigger: more than 2 non-trivial files, native and application code. T7 was divided: T7a is the frame path and the outline, T7b is auto-capture. Commits: facd350 (detector entry for frames in `packages/image-pipeline`), 6a05f16 (`react-native-vision-camera-worklets` 5.2.5), 8080f94 (capture: the live outline), 91d7892 (architecture document).

Result:

- Frame path: `useFrameOutput` (YUV, target 480 x 640) gives each frame to a frame worklet. The worklet calls the Nitro object `FrameDetector` synchronously. Android: the C++ `detectFrame` reads the Y plane (stride and rotation applied). iOS: `VNDetectDocumentSegmentationRequest` on the pixel buffer. The result goes into a Reanimated shared value and an SVG polygon in the marker color shows it. No frame leaves native memory and no frame is stored.
- An outline stays for 300 ms after the last result with an outline. Detection stops while a page is processed, while the screen is hidden and while the camera is not ready (`shouldDetectOutline`), and a late result is not shown (`isDetecting`).
- Development route `devicescan://dev/outline-check` shows the rate, the detection time and the facts of the last frame.

Evidence:

- `bun run test`: 316 + 14 + 41 pass, 0 fail (parent run). `test:native` and `test:native:asan` pass (writer run; the reviewer's fuzz run under sanitizers: 496 accepted, 309 refused, 0 failures). `accuracy` is unchanged. Lint, typecheck and format check pass.
- Builds (writer run, before the TypeScript-only correction pass): iOS Release for the simulator, `assembleRelease`, `check:apk` 0 findings, permissions unchanged, release package 204,323,424 bytes.
- Review: one blocking defect. The rotation map was 180 degrees wrong for `left` and `right` (in VisionCamera 5.2.5 the frame orientation `left` means a 90 degree clockwise turn). Corrected, with the library lines cited in the code. Also corrected: a stale outline after a stop, a UI import of `domain`, tests for the lifecycle gate and the 300 ms value, the frame size text in ARCHITECTURE.md.
- Android Emulator (debug build, a drawn test page as the camera image, placed away from the centre): the frame is 640 x 480 with orientation `left`; the app gives 90 degrees; the outline is on the page. With the old map put back for one run, the outline is 180 degrees away from the page, so the check can see the defect. Rate: 24 to 30 outlines per second; detection: median 1.3 to 2.3 ms, maximum 11 to 30 ms. Scan screen: the outline shows, it goes away during the photo job, two fast presses give one document, and the page of the document is cropped to the outline.

Known limits and points for the M1 gate (T18):

- iOS: not checked on a device (the simulator has no camera). The frame size on iOS is the preview size, so the Vision time must be measured on an iPhone. Vision has no confidence limit yet (T7b).
- The 15 fps figure is from an emulator. Measure it on physical phones.
- No limit on the detection rate (one detection for each frame, about 30 each second). Decide after the power measurement on a phone.
- On Android the Y plane can be limited range (16 to 235). The detector thresholds are relative, so no correction was made.
- The emulator test page comes from a replaced camera image file of the device tool (`~/.cache/serve-emu/camera/emulator-5554-back.png`, 1280 x 960; the emulator shows its left 720 x 960 part upright). Put the original checkerboard image back after the T7 checks.

### T7b Auto-capture (done 2026-12-12)

Route: one writer (delegated), one independent reviewer (the assessment was high), one writer for the corrections, then the parent spot check and device check. Trigger: more than 2 non-trivial files, native and application code. "Apple Vision for the still photo" was not in the T7b work; it is the new task T7c. Commits: 7932b77 (sharpness of a camera frame in `packages/image-pipeline`), 66ee94f (settings kept in the database), 6b69f36 (capture: auto-capture, guidance, speech), ffbdd56 (architecture document).

Result:

- Sharpness: for each frame the native code gives one figure for the pixels in the outline (sum of the Laplacian divided by the sum of the gradient, on edge pixels). A corner that is not a finite number gives "no outline".
- Rule (`steady-page.ts`): the page fills 20 % or more of the visible area, each corner is 2 % or more away from the visible edge, the corners move less than 2 % for 800 ms, and the sharpness is 0.25 or more and 80 % or more of the best value of the stable time. Then the app takes one photo.
- After a photo, auto-capture arms again only when the page is absent for 500 ms without a break or the outline moves more than 10 % (`auto-capture.ts`). No automatic photo while the screen is hidden, the app is in the background or a page job runs.
- Switch on the scan screen, kept in the `settings` table (key `capture.autoCapture`). A new installation starts with auto-capture on (Q18).
- Guidance on the screen and for the screen reader: "Move closer", "Move back", "Move left", "Move right", "Move up", "Move down", "Hold still", then "Page captured." A text is spoken after it stays for 700 ms, at most one each 2500 ms, in the announcement queue. The page edge is 6 px wide during the stable time.

Evidence:

- `bun run test`: 382 + 14 + 41 pass, 0 fail (parent run after the corrections). Typecheck and lint: 0 findings (parent run). `test:native` and `test:native:asan` pass, `accuracy` is unchanged (43.6 %), format check passes, iOS Release build for the simulator succeeds after the last native edit (writer runs).
- Builds before the correction pass (writer run): `assembleRelease` successful, `check:apk` 0 findings (1383 entries, 11185 classes). No Android release build after the corrections: the corrections did not change Android native behaviour.
- Review: no blocking defect; 6 points to correct and notes. Corrected (C1 to C9): corners that are not finite numbers, a test that the sharpness reads the correct region after each turn, a test with real values for a page that the view cuts, the re-arm rule for a continuous absence, the reference outline kept when the job start and the detection stop come in a different order, no automatic photo when the screen is not active, the announcement queue (React Native 0.88.1: iOS uses the queue option; Android ignores the option), and two texts in `ARCHITECTURE.md`. Each new test failed with a mutation of the code or failed before the change.
- Device-found defect D1: the page area was compared with the full frame, and the full-screen view shows only a part of the frame. A page of a third of the screen got "Move closer" and no photo. Corrected: the area is compared with the visible area.
- Android Emulator (debug build, drawn test pages as the camera image): 30 outlines per second, detection median 1.2 ms, sharpness 1.00 for the drawn page. A page that fits: "Hold still" for about 0.75 s, then one automatic photo and one document. Switch off: no photo in 9 s, and the switch stays off after an app restart. Switch on again: a photo. After the corrections: the page of a third of the screen gives an automatic photo (document "Scan 12 Dec 2026, 21:41"). The installed debug app had the native code from before the correction pass; the corrected JavaScript came from Metro.

Known limits and points for the M1 gate (T18):

- The limits (800 ms, 2 %, 20 %, 0.25, 80 %) come from an emulator with a drawn page. Adjust them on physical phones with paper pages and hand movement.
- When the scan screen opens again with the same page in view, auto-capture takes the same page again. T8 (batch) must decide the rule for this.
- The guidance text can lie over the bottom edge of a large page.
- Not checked on a device: iOS (live outline, Vision corners, the VoiceOver queue), TalkBack speech, the torch, the re-arm after a cancelled import. On Android the announcements have no queue, so a new text can stop the text before it.
- "Page captured." and "Making your page…" are two announcements; one announcement can be better with a screen reader.
- In a debug build the Expo development button covers the auto-capture switch. This is not in a release build.
- The emulator camera image file of the device tool holds a test page during the T7 and T8 checks. The device tool writes its checkerboard image again when the emulator starts.

### T7c Apple Vision for the still photo (done 2026-12-12)

Route: one writer (delegated), one independent reviewer (the assessment was high: untracked files), then small corrections by the parent and the parent device check. Trigger: more than 2 non-trivial files, native code. Commits: 6d8650b (`packages/image-pipeline` and the script `accuracy:vision`), faa495b (architecture document).

Result:

- iOS, still photo: `processPhoto` gets an optional segmenter function. On iOS it is Apple Vision `VNDetectDocumentSegmentationRequest` on the same small copy of 384 pixels that the classic detector uses (one decode, as before). `cpp/core` has no Apple code.
- Choice rule (`cpp/core/choose-outline.{hpp,cpp}`, pure, with host tests): the Vision outline is used when Vision found a document, the confidence is 0.8 or more (`kMinSegmentationConfidence`) and the corners, after a clamp into the photo, make a convex shape. If not, the classic result is used, which can be "no outline". A Vision error also gives the classic result.
- iOS, camera frames: an outline is shown only at or above the same limit.
- Android does not change.
- iOS Simulator: the still photo uses only the classic detector (see the evidence).
- `bun run accuracy:vision` runs the test set with the same rule and Vision on macOS.

Evidence:

- `bun run test`: 382 + 14 + 41 pass, 0 fail. `test:native` and `test:native:asan` pass. Typecheck, lint and format check pass (parent runs after the corrections).
- `bun run accuracy:vision`: 82.7 % (12 photos with no outline, 14 wrong outlines, app figure 87.1 %). `bun run accuracy` (classic): 43.6 %, unchanged. Writer, reviewer and parent got the same figures.
- Limit data (Vision on macOS, 100 photos): Vision gives an outline for each photo, 74 correct. 14 results have a confidence of exactly 0 (6 of them correct) and 51 have 0.99. With no limit the figure is 90.1 % with 26 wrong outlines; at 0.8 it is 82.7 % with 14 wrong; at 0.9 it is 78.3 % with 10 wrong. The limit 0.8 follows the rule "a wrong outline is worse than no outline". The figure is from the same photos that gave the limit.
- Builds (writer run, before the parent corrections): iOS Release for the simulator, `assembleRelease`, `check:apk` 0 findings (1383 entries, 11185 classes).
- Review: no blocking defect. 14 of 15 mutations made a test fail. Corrected by the parent: the header comment on a confidence of 0, and a test that holds the limit at 0.8 (it fails when the value is 0.7).
- iOS Simulator (parent): the app's Vision code, run in the iOS 26.0 and 27.0 simulators on photos that macOS detects correctly with a confidence of 0.99, gave a strip at the bottom of the photo with a confidence of 0.97 and 0.83, and the full photo with a confidence of 0. In the app (signed debug build) the second import of a process gave a page that was cropped to this wrong strip. Thus Vision is off in simulator builds. After the change, the same import gave the page of the classic detector.
- The Release simulator build with `CODE_SIGNING_ALLOWED=NO` shows "The library did not open." It has no keychain access, so it cannot read the database key. This is a property of that build command; the signed debug build opens the library. Use the signed build for device checks on the simulator.

Known limits and points for the M1 gate (T18):

- REQUIRED: check the Vision path on a physical iPhone (still photo and frames). It is not known if an iPhone gives results as macOS does or as the simulator does. The 82.7 % is a macOS figure.
- The confidence values on an iPhone can be different from macOS (0 or 0.99 for most photos). Check the limit there.
- A Vision failure is silent: the photo gets the classic outline and nothing records it.
- The first Vision call of a process loads the model (about 0.5 s on the Mac). No iPhone time is measured.
- On the iPhone 18 Pro simulator the device tool cannot press the Scan button by its reference ("covered by another element"); a press at its position works. Check with a screen reader if the Scan button is reachable (T18).

### T8 design (2026-12-12)

A read-only planner mapped the code and proposed the design; the parent checked two of its facts in the code. T8 is divided into T8a, T8b and T8c. Decisions:

- The open batch is a draft document: `documents.is_draft` (migration 2), at most one draft, and `pages.source`. Each page is stored (encrypted files and a row) as soon as it is made. A draft has no events and the Library list does not show it.
- Save is one transaction: it clears the draft flag and appends `captured` (the draft start time, the page count, the source), `processed` and `encrypted`. A change of a page in a draft writes no event (owner decision 4 of the storage proposal).
- Interrupted batch: the Library shows "N pages are not saved." with "Continue" and "Discard". Each discard asks first (this part of T17 comes with T8a). The close button of the camera keeps the draft.
- Routes: `scan` becomes a stack in the full-screen modal: the camera, and the review screen pushed on it. Camera button "Done", review button "Save".
- Rotate (T8b) makes the page again from the encrypted original with the crop corners shifted in a cycle; no native change. Delete (T8b) waits for the undo message before it removes the row and the files.
- Auto-capture after a return to the camera with pages in the batch starts disarmed: the first outline is the reference, and it arms after the page is gone for 500 ms or moves more than 10 %.
- Reorder (T8c) uses Gesture Handler (`usePanGesture` with `activateAfterLongPress`) and Reanimated; no new library.

### T8a Batch, camera strip and review with Save (done 2026-12-12)

Route: one writer (delegated), one independent reviewer (the assessment was high: untracked files), one correction pass (delegated writer), then the parent spot check and device check. Trigger: more than 2 non-trivial files. Commits: 5d7a9c9 (storage: migration 2 and the draft rules), 98a46ea (capture: batch use cases, queue, camera strip, review screen, mode switch, routes), af71bd4 (Library: the pages that are not saved), 0ba1666 (architecture document). Size: 36 files, 2042 insertions and 296 deletions from b1bdcd7.

Result:

- Migration 2: `documents.is_draft`, a partial unique index that permits one draft, `pages.source`. The Library list and `findById` do not show a draft.
- `DraftStore` (`findDraft`, `createDraft`, `addDraftPage`, `saveDraft`, `discardDraft`) in the SQLite adapter. `saveDraft(id, eventsFor)` reads the draft and its pages inside its transaction and makes the events from those rows. `discardDraft` reads the file names and deletes the rows in one transaction and gives the names back.
- Use cases `openBatch`, `saveBatch`, `discardBatch`, and `addPageToBatch(deps, photoName, source)`. One queue (`capture/application/batch-queue.ts`, `inBatchOrder` in the composition root) runs the page job, Save and Discard one after the other.
- Camera: the strip of pages with "Done", the "Batch mode" switch (setting `capture.mode`, batch at start, Q19). Single mode opens the review after each page. Auto-capture starts disarmed after a return with pages in the batch.
- Review screen (`app/scan/review.tsx`): the selected page, the strip, "Back to camera", "Save". Save announces "Document saved." and opens the document.
- Library: "N pages are not saved." with "Continue" and "Discard"; Discard asks first ("Keep page" / "Discard page").
- While a page job runs, these controls are disabled: Close, "Batch mode", "Import a photo", the thumbnails, the shutter, "Done".

Evidence:

- `bun run test`: 427 + 14 + 41 pass, 0 fail (parent run after the correction pass). Typecheck, lint and format check: exit 0. `expo export` for Android and iOS: exit 0 (writer runs).
- Review: one blocking defect and three points, all corrected in the one correction pass with tests first (13 failing tests before, 0 after).
  - B1: Save could run while a page job ran (the thumbnails stayed active, and each use case read the draft and then wrote in two steps). Results that the reviewer showed: a new draft with one page after the save, a `captured` event with a wrong page count and source, a lost page with no message. Correction: the queue, the event data from the rows of the save transaction, disabled thumbnails, a guard on Save.
  - N1 and N2: `discardBatch` could remove files of a saved document or leave files with no row. Correction: it removes only the files that `discardDraft` gives back.
  - N3: a mode change during a page job used the old mode. Correction: the switch is disabled during a page job.
  - 17 of 19 mutations made a test fail; the 2 that did not are harmless.
- Android Emulator (parent, after the corrections): during a page job the snapshot shows Close, "Batch mode", "Import a photo", the thumbnail, the shutter and "Done" as disabled. Two presses of Save at the same time gave one document ("Scan 12 Dec 2026, 23:34", 2 pages, "Captured"), no failure message and no draft. A draft of one page showed "1 page is not saved."; "Discard" then "Discard page" removed it.
- Android Emulator (parent, before the corrections): migration 2 kept the old documents; auto-capture took page 1 and no second photo in 5 s; a thumbnail opened the review at that page; after "Back to camera" no new photo in 9 s; the interrupted batch stayed after a relaunch; "Continue" opened the camera with the strip; "Keep page" kept the draft; single mode opened the review after one page; the mode setting stayed after a relaunch.
- iOS Simulator (parent, after the corrections): two imports gave "2 pages"; Done, then Save gave "Scan 12 Dec 2026, 23:36" with "Step 1 of 3. Imported. 2 pages".

Known limits and points for the M1 gate (T18):

- Not checked on a device: the arming of auto-capture after a page change, TalkBack and VoiceOver speech (also "Document saved.", which Android can drop during the route change), an import into a batch on Android, a mixed batch of camera and import pages.
- The two presses of Save came from two tool commands; it is not proved that they arrived in one frame. The guard itself has no test (no UI test runner).
- The queue has tests with fakes of the native modules and the real SQLite adapter; the picker path in the queue has no test.
- Crash gaps: a crash during an import, or during Discard after the rows are deleted, leaves encrypted files with no row. No step removes them yet.
- If the photo picker never comes back, the queue holds Save and Discard until the app starts again (the scan screen is already stuck in that case).
- The strip does not scroll to the newest page.
- In one Android screenshot the "Import a photo" button looked faint over the bottom of the page. Not examined.
- `security/infrastructure/schema-check.test.ts` holds the schema version in its expected messages. It must change with each migration.
- A new use case that changes the draft must run in `inBatchOrder`. The function `eventsFor` of `saveDraft` must not call a port (the transaction would not end).

### T8b Review actions: retake, rotate, delete with undo, move (done 2026-12-13)

Route: one writer (delegated), one independent reviewer (the assessment was high: untracked files), the parent device check, one small correction by the parent (crypto adapter, one file and its test), one correction pass (delegated writer), then the parent spot check and device check again. Trigger: more than 2 non-trivial files. Commits: 2a5b90b (crypto adapter), 5f16b24 (storage: `replaceDraftPage`, `deleteDraftPage`, `reorderDraftPages`), e457417 (capture: use cases, pure rules, review screen, retake route), 54d3c41 (architecture document). Size: 29 files, 2354 insertions and 186 deletions from 483b0df.

Result:

- Retake: route `/scan/retake?pageId=` shows the camera with "Retake page N of M" and "Back to review". The next page (shutter, auto-capture or import) replaces the page in one transaction; the position stays; the old files are removed after the commit. Auto-capture starts armed. The strip, "Done" and "Batch mode" are not shown.
- Rotate: 90 degrees clockwise for each press. The page is made again from the encrypted original. `crop_quad` keeps the corners in their first order and `rotation` keeps the turn; the render uses the corners shifted one place for each quarter turn (`capture/domain/page-rotation.ts`). The pixels of `image_file` are already turned: T9 and T10 must not apply `rotation` again. A page with no original cannot be rotated. A retake sets the turn back to 0.
- Delete with undo: the page is hidden at once and a row "Page deleted." with "Undo" shows below the page for 5 seconds (no time limit with a screen reader). The delete is committed when the time ends, before the next change, and when the screen loses the focus. The commit deletes the row, numbers the positions again and removes the files; with the last page it also deletes the draft, and the app goes back to the camera. If the app stops before the commit, the page is there again.
- Move: "Move left" and "Move right" buttons and the same two accessibility actions on each thumbnail. The storage writes all positions in one transaction.
- All these use cases run in `inBatchOrder`. `getBatch` also runs in it.
- Auto-capture starts disarmed after each return from the review, with pages in the batch or with none (owner default chosen by the parent: a page that was just deleted must not be taken again at once). A camera that opens new keeps the T8a rule.
- "Import a photo" on the camera has a solid dark background.

Evidence:

- `bun run test`: 503 + 14 + 41 pass, 0 fail (parent run after the correction pass). Typecheck, lint and format check: exit 0. `expo export` for Android and iOS: exit 0 (writer runs).
- Review: no blocking defect; 30 of 32 mutations made a test fail; the two gaps got tests in the correction pass (a retake sets the turn to 0; a reorder with a repeated id is refused). The review also verified: no double commit of a delete, the queue around each use case, no port call inside a transaction, the rotate direction, the file safety after a failure.
- Defect that only the device check found: on the iOS Simulator the app stopped (SIGTRAP) at each press of "Rotate". Cause: `react-native-quick-crypto` gives the decrypted bytes as a `Buffer`; the file write of Expo on iOS traps on a typed array of a kind that it does not know (`JavaScriptTypedArray.init`); Rotate is the first code that writes decrypted bytes to a file. Correction: the crypto adapter gives plain `Uint8Array` views (test first). After it, Rotate works on iOS.
- Device findings corrected in the correction pass: the toast covered "Back to camera" and the move buttons (now a row in the layout, because the HeroUI toast has only top and bottom placement for one call); the camera took a photo at once after the delete of the last page; "Import a photo" was faint over a white page; a wrong page number for the screen reader after Undo; small text and navigation points.
- Android Emulator (parent): Rotate turned the page clockwise and made a new thumbnail. Two moves put the turned page at place 3 and disabled "Move right". Delete then Undo put the page back at its place. A delete was final after the time limit. "Back to camera" worked while the row showed, and the strip had one page less. After the delete of the last pages the app went back to the camera and took no photo in 13 s; the Library showed no batch. A new camera with an empty batch took a page at once. Retake with auto-capture replaced page 2 and came back to page 2. In single mode a retake came back to the one review. The batch with its turned page stayed after a relaunch. Save gave "Scan 13 Dec 2026, 00:06" with 2 pages.
- iOS Simulator (parent): four turns gave the first state. "Back to review" changed nothing. Delete then Undo worked. Retake by import replaced page 2. Save gave "Scan 13 Dec 2026, 00:08" with the turned page as page 1. After the corrections: rotate, delete, the row, "Back to camera" (one page in the strip), then Discard from the Library.

Known limits and points for the M1 gate (T18):

- Not checked: TalkBack and VoiceOver (the row, the accessibility actions of the thumbnails, the spoken page number after a move and after Undo; on iOS "Undo" comes before "Page deleted." in the element order), a small phone (about 320 points wide), the rotate time on a slow Android phone, the focus guard after the last delete with a system back gesture.
- The undo row is a new visual element; check it against the design in the M1 gate.
- In a debug build on Android the Expo development button lies over "Move right". Use the link with `__expo_disable_fab=1` for device checks.
- Crash gap: a crash after a commit and before the file removal leaves old encrypted files with no row (the same gap as Discard).
- The write of the decrypted original into the work folder is in `composition-root.ts`; move it to `imaging/infrastructure/work-folder.ts` when that file changes next.
- A checkout with an old `.expo/types/router.d.ts` fails the typecheck for a new route until Metro starts one time. A new clone needs nothing.
- Never give a `Buffer` to an Expo module function on iOS.

### T8c Drag to reorder in the review strip (done 2026-12-13)

Route: one writer (delegated); the assessment was medium (`executable_change`, no untracked file), so no separate reviewer (receipt-driven development is off, the writer did not use a small-model profile); parent spot check and device check on the two systems. Commits: 9f5b230 (capture), cae5f16 (architecture document). Size: 9 files, 469 insertions and 32 deletions from 2bd86ce.

Result:

- In the strip of the review screen, a hold of 300 ms picks a thumbnail up (1.08 times larger, a light border); it follows the finger; the other thumbnails move to show the new place; the release stores the order. The camera strip does not change.
- Gesture Handler 3.3.0 `usePanGesture` with `activateAfterLongPress: 300` on each thumbnail, in the Gesture Handler `ScrollView`. A finger that moves before the delay scrolls the strip; a short press selects the page.
- Pure rules `dropIndex` and `slotAfterMove` (`capture/domain/page-order.ts`, worklets) and `dropPage` (`capture/application/review-state.ts`). The drop uses the same path as the move buttons: an open delete is committed first, `movePage` runs in `inBatchOrder`, the new place is announced, a failure shows "The page was not moved" and the stored order comes back.
- With "reduce motion" the other thumbnails move with no animation. No haptic feedback (no installed module gives it). No scroll during a drag: a page past the visible end moves with the buttons or with more than one drag.

Evidence:

- `bun run test`: 515 + 14 + 41 pass, 0 fail (parent run). Typecheck, lint and format check: exit 0. `expo export` for Android and iOS: exit 0 (writer runs).
- Android Emulator (parent, 4 pages, one turned as a marker): a hold and drag of two places put the page at place 3 and kept it selected; a fast swipe with no hold changed nothing; a tap selected a page; a drag past the end stopped at place 4 and a drag past the start at place 1; a screenshot during a slow drag showed the lifted thumbnail over the others; with "Page deleted." shown, a drag removed the row and gave the correct order of 3 pages; the order stayed after a relaunch; a hold and drag on the camera strip did nothing.
- iOS Simulator (parent, 3 imported pages): a drag of page 1 to place 3 and of the last page to place 1 gave the correct order; a fast swipe changed nothing; a tap selected a page; the selected page stayed selected after each move.

Known limits and points for the M1 gate (T18):

- Not checked: a real finger (the hold time, the feel), "reduce motion", a second drag during a change, the failure path on a device, TalkBack and VoiceOver (the thumbnails are positioned by a shared map: check the reading order of the strip; the move actions stay the way for screen reader users).
- The device tool shows only one thumbnail of the review strip in its compact snapshot on Android; the raw tree has all of them.
- `TILE_WIDTH`, `TILE_HEIGHT` and `GAP` in `batch-strip.tsx` copy the size classes of the tile. They must change together.

### T9 Design of the manual crop (plan of 2026-12-13, read-only planner)

Facts from the code at commit d2c835c:

- No screen opens a crop editor. The "Crop" button of the document screen has no handler, and that screen shows only page 1. No user interface reads `noOutlineFound`; `BatchPage` does not carry it.
- A crop change is not an event (decision 4 of the event log proposal). Only `DraftStore.replaceDraftPage` can replace a page. No port replaces a page of a saved document.
- `crop_quad` is in pixels of the upright source photo. The `pages` row does not hold the size of the source photo (`width` and `height` are the size of the processed page).
- The Hough lines and the side fit of the classic detector are private in `detect.cpp`; only the final outline comes out.

Decisions of the parent (scope order, not product decisions):

- T9 changes pages of the batch (draft) only, from the review screen. The crop of a page of a saved document is task T10b, because it needs a new storage port and a page selection that the filters also need (F35). The editor screen and the use case must not depend on "draft" or "saved".
- One new native method, `prepareCrop(inputPath, displayPath, displayEdge)`, gives a display copy (long edge 2048 pixels), the source size and the line segments in source pixels from one decode. The editor shows the copy as a data URI; no plain file stays on the disk.
- The editor shows the photo turned by `rotation`. Handle `k` on the screen changes `rotatedQuad(quad, rotation)[k]`. The mapping is in pure functions with tests.
- Snap: a corner goes to a crossing of two segments within 16 pt, else onto a segment within 10 pt; an edge goes onto a segment within 6 degrees and 12 pt. The snap is a function of the raw finger position, thus a finger that moves away releases it. Steps of the screen reader do not snap.
- Rules for a move: all corners stay in the photo, the shape stays convex and clockwise, a side is 2 % of the short edge or more. If a move breaks a rule, the last correct position stays.
- Apply copies the rotate path: decrypt the original, `process` with `rotatedQuad(quad, rotation)`, new thumbnail, `replaceDraftPage` with the new corners and no `noOutlineFound`, in `inBatchOrder`, no event. A failure keeps the old page.
- One pan gesture on the photo selects the nearest handle within 32 pt. The magnifier (T9c) is a round view with the same picture at 2 times, on the side away from the finger. No new dependency.

Forecast: approximately 1,750 authored lines (T9a 650, T9b 750, T9c 350). Delivery strategy `exception-ok` stays.

### T9a Crop data and rules (done 2026-12-13)

Route: delegated writer, independent review (risk tier high: new files), one delegated correction pass. Commits: `bb762bd` (pipeline), `f6f50af` (imaging), `4ed17f8` (capture rules).

Result:

- C++ `findSegments` (`detect.cpp`): each Hough line gives its longest supported run (gaps of 3 steps or less stay in one run; a run shorter than a tenth of the short edge gives no segment), fitted to sub-pixel position, clamped to the image. 40 segments at most (the limit of the Hough lines). The detect path did not change: `bun run accuracy` gives the same figures before and after (43.6 %, 54 no outline, 3 wrong, app figure 64.3 %).
- Nitro method `prepareCrop(inputPath, displayPath, displayEdge)`: one decode; gives the upright source size, the display size, the segments and the outline in source pixels; writes the display JPEG as the last step, thus a failure leaves no plain file. It uses the classic detector on the two systems. On an iOS device, `process` can use the Apple Vision outline: the editor (T9b) must start from the stored `crop_quad` and use `outline` only for "Use detected outline".
- Pure worklet rules in `capture/domain`: `crop-quad.ts` (`isValidQuad`, `moveCorner`, `moveEdge`, `fullQuad`; coordinates of the photo, origin at 0; a positive edge distance moves the edge out; adjacent sides at 10 degrees or less to the edge make the corner move along the normal), `crop-snap.ts` (`snapCorner`, `snapEdge`; the limits are inclusive; `snapEdge` gives a distance or `null`), `crop-view.ts` (`shownRect`, `toView`, `toSource`, `quadToView`, `quadToSource`, `segmentsToView`; `toSource` clamps to the photo), `inverseRotation` in `page-rotation.ts`.
- No `capture/application/index.ts` exists. The T9b use-case module re-exports the crop rules for the screen, as `review-state.ts` does.
- The development screen `/dev/pipeline-check` has a "Crop data" part. It is not part of the 1.5 s total.

Review: one blocking defect. `quadToSource` gave a corner one float step outside the photo (for example 1000.0000000000002), and `isValidQuad` or the native corner check then refused the quad. Corrected: `toSource` clamps. The correction pass also closed 9 test gaps from the mutation table (49 of 59 mutations killed before it) and removed a limit check that could not run. One mutation still passes: a gap limit of 2 in place of 3 (no synthetic image gives a gap of exactly 3 steps).

Checks (parent, after the correction pass): `bun run test` 574 + 14 + 41 pass, 0 fail; `bun run test:native` and the ASan run pass (writer); typecheck, lint, format exit 0; Android and iOS debug builds exit 0.

Device check (2026-12-13, synthetic 12-megapixel photo, 5 runs):

| Device | Median | Maximum | Sides with a segment | Segments | Outline | Turned photo (EXIF 6) |
| --- | --- | --- | --- | --- | --- | --- |
| Android Emulator (Pixel 10 Pro image) | 156 ms | 213.8 ms | 4 of 4 | 20 | correct | 4032 x 3024, outline correct |
| iOS Simulator (iPhone 18 Pro) | 78.3 ms | 81.9 ms | 4 of 4 | 20 | correct | 4032 x 3024, outline correct |

Display copy 2048 x 1536 on the two devices. Not proved: the time on a slow Android phone; segments on real photos with text (T9b device check).

### T9b Crop editor for a page of the batch (done 2026-12-13)

Route: delegated writer, independent review (risk tier high: new files), one delegated correction pass, then one inline correction by the parent (button rows). Commits: `d41e9da` (work folder), `03ec8ac` (handle rules), `3b2af31` (use case), `9e029cb` (screen), `8579551` (architecture).

Result:

- Use cases in `capture/application/crop-page.ts`: `openCrop` (decrypts the original into the work folder, calls `prepareCrop`, gives the stored `crop_quad`, the segments, and `outline` only when it is a valid quad) and `cropBatchPage` (makes the page again from the original with the new quad and keeps the rotation). The two run in the batch queue (`inBatchOrder`). The module does not depend on "draft" or "saved" in its screen part; T10b adds the saved-page path.
- Pure rules in `capture/domain/crop-handles.ts`: `dragHandle`, `nearestHandle` (32 pt), `handlePoint`, `sameQuad`.
- Screen `/scan/crop` (`crop-screen.tsx`, `crop-overlay.tsx`, `crop-batch.tsx`): the photo with 8 handles (4 corners, 4 edges), one pan gesture, snap to the lines that the app found, "Reset" (full photo), "Use page edges" (only when the app found an outline), "Cancel", "Apply".
- No outline (Q20): the page has `noOutlineFound`. Single mode and retake open the editor at once. Batch mode continues; the thumbnail has a mark "!" in the camera strip and in the review strip, the label is "Page 2 of 2. The app did not find the page edges.", and the review shows "The app did not find the page edges. Set the crop." Apply clears the mark, also with no change to the quad. Save stays available.
- Review action row: "Retake", "Rotate", "Crop", "Delete".

Review: one blocking defect (B1). The Android back button during Apply closed the editor; the late `router.back()` then closed the review also. Corrected: `usePreventRemove(isApplying)`, and `router.back()` runs only when the screen has the focus. The correction pass also changed these points: Apply with no change on a page with no outline now does work and clears the mark; `needsCrop` is true only when the page has an original; the label "Use page edges" replaces "Use detected outline"; the pan starts with no minimum distance; a snap that gives a quad that is not valid falls back to the raw finger point. Mutation result before the correction: 34 of 37 killed.

Parent decisions:

- Retake of a page that gets no outline opens the editor at once (the same rule as single mode).
- Button rows have two buttons with equal widths in a row (`ROW_BUTTON` in `crop-screen.tsx`). The measured rows of the correction pass cut labels in a word on iOS ("Ret/ake"); the parent replaced them. `ROW_BUTTON` is exported from `crop-screen.tsx` and used by `review-screen.tsx`; a `shared/ui` module is the better place when a third screen needs it.

Checks (parent, at the commits): `bun run test` 629 + 14 + 41 pass, 0 fail; typecheck, lint, `format:check` exit 0. `expo export` for the two systems exit 0 (writer, before the inline row correction; not run again after it).

Device check (2026-12-13):

| Check | iOS Simulator (imported photos) | Android Emulator (camera) |
| --- | --- | --- |
| Editor opens with the quad on the page | pass | pass |
| Corner drag, edge drag, snap to the page corner | pass | pass |
| Apply makes the page again | pass | pass |
| Page turned 90, 180, 270 degrees: picture and overlay align | pass | not done |
| "Reset", "Use page edges", "Cancel" | pass | not done |
| No outline: batch mode mark and message, single mode and retake open the editor | not done (no camera) | pass |
| Apply with no change clears the mark | not done | pass |
| System back button in the editor goes to the review only | not applicable | pass |
| Action row 2 x 2 with full labels | pass | pass |

Not proved:

- B1 on a device: the device tool cannot press back in the short time of Apply. The proof is the code review and the API check of the writer.
- Snap limit: on a line that the app found, a move smaller than the snap limit (10 to 16 pt) goes back to the line. Thus a crop slightly inside a found edge is not possible. This needs a test with a real finger; the options are smaller limits or a snap switch.
- Apply time on a slow Android phone; memory use of the 2048 px display copy; a small phone screen; a page with no original.
- Screen readers (T9c).

### T9c Magnifier and screen reader handles (done 2026-12-13)

State: done. The writer result and the correction pass are committed; the device check is recorded below.

Route: delegated writer, independent review (risk tier high: new files). Commits of the writer result: `feat(capture): add the step, speech and magnifier rules for the crop`, `feat(capture): add the magnifier and the adjustable handles to the crop editor`, `docs(architecture): describe the magnifier and the crop steps`.

Writer result:

- Pure rules in `capture/domain`: `crop-step.ts` (`stepHandle`: out, in, and the four corner directions; no snap; a refused step gives `moved: false`), `crop-speech.ts` (labels, hints, value text in whole percent of the shown photo, "On a page edge." with a tolerance of 2 pt in view points), `crop-magnifier.ts` (`magnifierSide`, `magnifierShift`).
- `crop-handle-controls.tsx`: 8 adjustable controls on the handles. Android declares `increment`, `decrement` and the 4 corner moves. iOS declares only the 4 corner moves (each declared action becomes a custom action on iOS) and announces the new value after a step, because VoiceOver reads the value before the new value comes back.
- `crop-magnifier.tsx`: a round view, the picture at 2 times centered on the active handle, in a top corner of the picture area away from the finger; it stays mounted with opacity 0 when no drag is active.
- Parent decisions in the brief: increment moves the handle out and decrement moves it in; a corner step is 1 % of the width and of the height; an edge step is 1 % of the dimension that the edge faces; corners have the actions "Move left", "Move right", "Move up", "Move down"; a refused step announces "The handle cannot move more in this direction."; the reading order follows the screen (Cancel, header, message, photo, 8 handles, controls, Apply).

Checks (parent, at the writer result): `bun run test` 659 + 14 + 41 pass, 0 fail; typecheck, lint, `format:check` exit 0; `expo export` for the two systems exit 0 (writer).

Review: one blocking defect and 7 points. 26 of 31 mutations killed. Decisions of the parent for the one correction pass:

| Point | Finding | Decision |
| --- | --- | --- |
| B1 | An "out" step on an edge at the photo border makes the crop smaller with no announcement: `moveEdge` clamps the corners to the photo, and with slanted sides the corners slide in along the side; `stepHandle` gives `moved: true`. | Correct. In `stepHandle`, refuse an edge step when the middle of the edge moves along the normal by less than half of the step. Add a test with a trapezoid (top (50,0) to (350,0), bottom (10,200) to (390,200)). |
| 1 | It is not proved that TalkBack reads the new value after a step (the value text goes into the content description; React Native sends no value event). | Check with TalkBack. If the check is not possible or TalkBack is silent, announce the new value on Android also. |
| 2 | Fast steps can use an old quad: `onStep` reads `quad.get()`, and a `set` from the JavaScript thread is asynchronous. | Correct. Compute each step from a ref that holds the last quad that the screen set. |
| 3 | Test gaps: no "On a page edge." case for a corner at a crossing of two lines; no value text for corners 1 and 3; no case that tells `round` from `floor` for x. | Add the 3 cases. |
| 4 | The magnifier is at the top corner of the picture area, not of the photo. On a photo with margins it is partly on the dark margin. | Accept: it hides less of the photo. `ARCHITECTURE.md` already says this. |
| 5 | The reading order of the 8 handles on iOS depends on UIKit keeping the list order for containers with equal frames. | Check with VoiceOver on a physical iPhone (T18). If the order is wrong, give an explicit order. |
| 6 | The hints repeat what the screen reader says for an adjustable control. | Correct. Corner hint: "More directions are in the actions." Edge: no hint. |
| 7 | The magnifier keeps a second decoded copy of the picture in memory. | Accept. Measure the memory on a physical phone (T18). |

Correction pass (on the Raspberry Pi): one delegated writer (Codex; Claude children on the Pi have no shell), parent review of the diff. Commits: `2722f21` (`fix(capture): refuse an edge step that does not move the edge`), `123f08e` (`fix(capture): announce each crop step and shorten the handle hints`), `58427eb` (`docs(architecture): describe the crop step announcements`). Risk assessment from 90aa45d: medium, `review_due: false` (`under_budget`, 249 lines).

- B1: `stepHandle` refuses an edge step when the middle of the edge moves along the normal by less than half of the step. RED: the trapezoid test gave `moved: true` (top corners 50 and 350 became 50.4 and 349.6). A second test holds the half-step limit (exactly half is accepted).
- Point 1: each step announces the new value on the two systems (one announcement for each step). Reason: TalkBack could not be checked.
- Point 2: a ref `lastQuad` holds the last quad that the screen set (start, drag end, step, Reset, "Use page edges"); each step reads it. No UI test runner: checked by the parent review of all five paths.
- Point 3: the 3 test cases (a corner at a crossing, corners 1 and 3, round and not floor). They passed at once; four code mutations made them fail.
- Point 6: corner hint "More directions are in the actions."; edges have no hint. RED: 2 of 15 failed with the old hints.
- Checks (writer, after the last change): `bun run test` 667 + 14 + 41 pass, 0 fail; typecheck, lint, `format:check` exit 0; `expo export` for the two systems exit 0.

Device check (2026-12-13, MacBook child, Metro on the Pi at 58427eb, debug app with the native code of 8251ecf):

| Check | iOS Simulator (iPhone 18 Pro) | Android Emulator (Pixel 10 Pro) |
| --- | --- | --- |
| Magnifier, page with no turn: shows only during a drag, round, 2 times, centered on the handle, top corner away from the finger, hidden after release | pass (finger at the bottom right: top left; finger near the top left: top right) | pass; it changes to the top right only when the handle is near the top-left corner of the picture (6 % / 5 %); at 28 % / 27 % it stays top left and does not cover the handle |
| Magnifier on pages turned 90, 180, 270 degrees | pass | pass |
| Accessibility tree of the 8 handles | labels, values and " On a page edge." correct; corner actions "Move left/right/up/down"; the tool shows no hint and the role "other" | role SeekBar (adjustable); label and value correct; the tool shows no hint and no actions |
| Run an accessibility action | not possible (the tool cannot) | not possible (the tool cannot) |
| Apply makes the page again; Cancel changes nothing | pass | pass |
| TalkBack on the emulator | not applicable | installed, off; the tool cannot drive it |

Not proved (points for the M1 gate, T18):

- The hint text, the actions, the spoken value after a step and the refused-step announcement with VoiceOver and TalkBack. On Android TalkBack can also read the changed value by itself: check for a double announcement.
- Android Emulator: during a slow drag the yellow outline stayed at an old position for more than 5 s while the handles moved; it caught up after the release (screenshot `and-p1-mag-TL-drag-b-outline-lag.png` in the MacBook child's scratch folder). iOS did not do this. Cause not known (debug build on an emulator, or the second picture of the magnifier). Check on a physical Android phone; if it lags there, it is a defect.
- The reading order of the handles differs: iOS goes round clockwise, Android row by row (point 5).

Device procedure facts: the Android Emulator cannot reach the Pi on the LAN (`NoRouteToHostException`; the Mac can). The check used `adb reverse tcp:8081` and a temporary TCP relay on the Mac from `127.0.0.1:8081` to `192.168.1.42:8081`, then `__expo_url=http://localhost:8081`; the relay was stopped after the check. The emulator camera opened with "Batch mode" off took a photo at once; the batches were discarded and "Batch mode" is on again.

### T10 design (plan of 2026-12-13, read-only planner, parent corrections)

Facts from the code at 58427eb:

- `processPhoto` always runs `enhance` (`packages/image-pipeline/cpp/core/process.cpp`); the Nitro `process` has no filter input. `enhance` divides each RGB channel by a local paper estimate (blocks of 64 px) and applies a contrast table: that is the "Colour" look of Q22.
- `PageFilter` (`library/domain/page.ts`) already has `auto`, `colour`, `greyscale`, `black-and-white`, `original`, `whiteboard`, `faded-text`. New pages get `auto`, 1. The columns `filter` and `filter_intensity` exist (no migration).
- Rotate and crop Apply make the page again from the encrypted original (the processed page is never an input), thus 10 edits give the same pixels as 1 edit today. They keep the stored filter but do not give it to the pipeline. A retake resets the filter to `auto`, 1.
- No time is recorded for a render again. The estimate for a full render plus thumbnail and encrypted writes on the Android Emulator is above 500 ms, thus F03 and F36 need a small preview render.
- HeroUI Native 1.1.2 has `TagGroup` (single selection, already in the Library) and `Slider` (`onChange`, `onChangeEnd`; the thumb has no increment or decrement action, thus the app must add them).

Parent correction of the plan: F36 is in M1 (spec: "Whiteboard removes glare and makes marker colours strong. Faded text increases the contrast of weak print. A slider sets the intensity of each filter."). Thus T10 has 7 filters: Auto, Colour, Greyscale, Black and white, Original, Whiteboard, Faded text.

Split (each about 400 lines, planning guide only):

- T10.1, C++: `cpp/core/filter.{hpp,cpp}`, a filter name and an intensity for `processPhoto` and the Nitro `process` (`bun run specs`, generated code in git), `autoChoice` in the result. Intensity t (Q23, Q24): Colour = mix of the cropped page B and `enhance(B)` by t; Greyscale = luma of that mix; Auto = Colour or Greyscale by the measure; Whiteboard and Faded text = mix of B and their full effect by t; Black and white = threshold on luma of `enhance(B)`, set by t; Original = B (no intensity). Auto measure on `enhance(B)` at 512 px with a 3 % margin: Colour when 0.1 % or more of the pixels have chroma 40 or more (thresholds to measure on the test set). Host tests first, among them the 10-edit test: 10 renders from the original with mixed settings, then the final settings, give the same bytes as one render; a control chain that reads its own output must show a loss (PSNR below 40 dB). UBSan instead of ASan on the Pi.
- T10.2, application: one shared "render again from the original" function for rotate, crop and filter; `filterBatchPage`; rotate and crop give the stored filter to the pipeline (test); `BatchPage` gets `filter` and `filterIntensity`; the TypeScript 10-edit test with a fake pipeline.
- T10.3, UI: "Filter" in the review action row, `TagGroup` for the 7 filters, `Slider` (hidden for Original), a preview render at about 1280 px from memory for the 500 ms limit, the full render on release in the batch queue; the slider gets increment and decrement actions for the screen reader. Native build and device check (500 ms) on the MacBook.

Open owner questions for later sub-tasks (asked when they block): a filter for one page or for all pages (T10.3); does a retake keep the filter (T10.2).

Name note: the sub-tasks were first called T10a, T10b and T10c. "T10b" is also the checklist task for a page of a saved document, thus the sub-tasks are T10.1, T10.2 and T10.3.

### T10.1 done (C++ filters)

Route: delegated (one Codex writer, 15 files; the parent has no shell on this machine). The parent read the diff of `filter.cpp`, `process.cpp`, the Nitro spec, `HybridImagePipeline.cpp` and the app adapter.

- `cpp/core/filter.{hpp,cpp}`: `applyFilter(page, filter, intensity)`. Colour at t = 1 is the old path (no second page buffer). A mix (0 < t < 1, or Auto) copies B once. Greyscale = Rec. 601 luma of the colour mix. Auto measures `enhance(B)` at 512 px with a 3 % margin (limits not yet measured on the test set). Black and white: threshold `96 + 128 t` on luma of `enhance(B)`. Original: B, the intensity is checked but has no effect. Whiteboard full effect: enhanced pixels with all channels 200 or more become white; other pixels get 1.5 times the distance of each channel from the strongest channel. Faded text full effect: `enhance` with the levels 0.6 to 1.0 of the local paper colour (Colour uses 0.25 to 0.9), which keeps light strokes that Colour makes white. NaN, a value outside 0..1 and an unknown name are refused.
- `processPhoto` and the Nitro `process` get `filter` and `intensity`; the result gets `autoChoice` (the chosen filter for Auto, else the input name) and `filterMs` (includes `enhanceMs`). Generated Nitro code made again (`bun run specs`). `android/CMakeLists.txt` lists `filter.cpp`.
- The app adapter passes `"colour"`, 1: no change for the user. The port is unchanged until T10.2.

Evidence (Pi):

- RED: native build failed (no `core/filter.hpp`); the adapter test got `undefined, undefined` in place of `"colour", 1`.
- GREEN: `test:native` 112 pass (103 before). Colour at 100 % gives the same JPEG bytes as the old path. 10 renders from the original with mixed settings, then the final settings, give the same bytes as one render; the control chain that reads its own output gives PSNR 8.10 dB (limit: below 40 dB).
- UBSan (g++): 112 pass. ASan: not available on this machine.
- `accuracy`: 43.6 %, 54 no outline, 3 wrong (unchanged). `bun run test`: 667 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: exit 0. `expo export` Android and iOS: exit 0, no change to tracked files.

Commits: `3cc6158` (feature), `f631819` (evidence). Assessment: medium, `review_due` false (`under_budget`).

### T10.2 done (application)

Route: delegated (one Codex writer, 19 files). The parent read `render-page.ts`, `filter-page.ts`, the crop and rotate use cases and the import settings.

- `capture/application/render-page.ts`: `pageWithOriginal` and `renderBatchPage` (decrypt the original, `process` with the rotated crop and the page filter and intensity, thumbnail, encrypted writes with new names, `replaceDraftPage`, clean-up; the old files go after the commit). Rotate and crop use it and give the stored filter and intensity to the pipeline. Crop still removes `noOutlineFound`.
- `capture/application/filter-page.ts`: `filterBatchPage` refuses an unknown filter and an intensity that is not a finite number from 0 to 1 before file work; it does nothing when the settings do not change. Composition root: `filterPage` in `inBatchOrder`. No event (draft pages).
- The port: `process(..., filter, intensity)`; `ImageFilter` from `IMAGE_FILTERS` in `imaging/application/ports.ts`; `PipelineRun` has `filterMs` and `autoChoice`. Union check: `IMAGE_FILTERS satisfies readonly PageFilter[]` in one direction, the typed `includes(filter)` in the other. The pipeline check passes `"colour"`, 1.
- New pages: `NEW_PAGE_SETTINGS` (Auto, 1) go to the pipeline. Visible change: Auto can give Greyscale (Q22). A retake keeps the filter and the intensity (Q25). `BatchPage` has `filter` and `filterIntensity`. The SQLite adapter already wrote both columns (no storage change).

Evidence (Pi):

- RED: 171 pass, 15 fail, 1 module error (rotate, crop and retake gave no settings; the adapter forced Colour at 1; no filter use case).
- GREEN: 194 focused tests pass. The TypeScript 10-edit test: each pipeline call read the original photo bytes; the last call had the final crop, 270 degrees, Faded text, 0.2; the stored page agrees; no event.
- `bun run test`: 681 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: exit 0. `expo export` Android and iOS: exit 0, no change to tracked files.

### T10.3a done (preview and batch filter)

Route: delegated (one Codex writer, 25 files with generated code). The parent read `preview.cpp`, the two mutexes in `HybridImagePipeline.cpp` and `filter-preview.ts`.

- Native (`cpp/core/preview.{hpp,cpp}`, in `android/CMakeLists.txt`): `preparePreview` decodes the original one time, crops and turns it, makes it smaller (long edge 1280, no upscale) and writes a JPEG at quality 95 with no filter; it takes `heavyJob`. `previewFilter` decodes that base, applies the filter and writes a JPEG at quality 85; it takes its own `previewJob` mutex, thus a full render of the batch does not stop the slider.
- Use cases (`capture/application/filter-preview.ts`): `openFilterPreview` (the plain original is removed at once; the base stays until close), `renderFilterPreview` (gives the bytes, the size, `autoChoice` and the time; removes its output), `closeFilterPreview` (a second call is safe). `filterBatch`: all pages in order, skips a page with no change, stops at the first failure (the pages before it keep the new settings). A new page of a batch gets the filter and intensity of the first page (Q27); a new batch starts at Auto, 1. Open and `filterBatch` run in `inBatchOrder`; render and close do not.

Evidence (Pi):

- RED: native build failed (no preview header); the adapter, inheritance and use-case tests failed.
- GREEN: `test:native` 115 pass; UBSan 115 pass; ASan not available on this machine. Colour preview at 1280 px: 61 ms on the Pi host; PSNR against the full page made smaller: 36.64 dB (the test needs 35 dB or more: JPEG loss and the 64 px blocks of `enhance`).
- `accuracy` unchanged (43.6 %, 54, 3). `bun run test`: 691 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: exit 0. `expo export` Android and iOS: exit 0, no change to tracked files.

### T10.3b done (filter panel and device check)

Route: delegated (one Codex writer, 7 files). The parent wrote all UI text and read `filter-panel.tsx`, `use-filter-preview.ts` and the review screen changes.

- Change from the plan (parent decision, because of Q26): no render on slider release. The slider changes only the preview; "Apply to all pages" runs `filterBatch` one time. A render of all pages on each release would be slow.
- Review action row: Retake, Rotate, Crop, Filter, Delete. "Filter" opens the panel in the review screen: heading "Filter for all pages", `TagGroup` of the 7 filters, the Auto note ("Auto uses Colour for this page." or "... Greyscale ..."), the slider ("Intensity"; "Threshold" with "Higher keeps lighter marks black." for Black and white; none for Original), "Cancel" and "Apply to all pages". A new choice starts at 1, Black and white at 0.5. The strip, the action row and Save are hidden while the panel is open; a back gesture is Cancel; blur and unmount close the preview.
- Render queue (`capture/application/filter-panel.ts`): one preview at a time, only the latest value waits, old results and failures do not change the screen. Slider: 1 % by drag; the thumb is `adjustable` with increment and decrement actions of 10 % (0 to 100 %).
- A development line `Preview: <n> ms` shows only in a debug build (the release exports do not contain it).

Evidence (Pi): RED (no module; then 3 queue tests failed), GREEN 9 panel tests (36 assertions). `bun run test`: 700 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: exit 0. `expo export` Android and iOS: exit 0. No `StyleSheet`, no `TODO(copy)`.

Native build of `79b21ee` on the MacBook (temporary clone, deleted after): `bun install` exit 0; Android `bun run android --device emulator-5554 --no-bundler` exit 0 (Gradle 8 min 6 s); iOS `bun run ios --device ... --no-bundler` exit 0 (0 errors, 13 warnings). The new debug app is on both devices. Procedure fact: `apps/mobile/ios` is not in git, thus `(cd ios && pod install)` before `bun run ios` fails; `bun run ios` runs the prebuild and CocoaPods itself, so the separate `pod install` is not necessary. Xcode keeps build output in `~/Library/Developer/Xcode/DerivedData` (not a copy of the repository).

First device check attempt: not run. Metro on the Pi stopped at about 20:47 while the builds ran (the swap of the Pi was full when Metro started).

Device check, iOS Simulator (2026-12-13, 22:55 to 23:05, app of `79b21ee`, JavaScript from Metro on the Pi):

| Item | Result |
| --- | --- |
| Action row (Retake, Rotate, Crop, Filter, Delete) | pass; the tool cannot show iOS hints |
| Panel content (heading, 7 filters, Auto selected, Auto note, "Intensity" 100 %, Cancel, Apply; strip, actions and Save hidden) | pass |
| Preview time (limit 500 ms) | pass: open 126 ms, filter changes 27 to 39 ms, slider 17 to 69 ms; maximum 126 ms, median 32 ms (11 values) |
| Look | pass: Original has no tone change; Black and white has 0.00 % colour pixels |
| Black and white | pass: "Threshold", starts at 50 %, helper line; at 8 % 48.6 % black, at 92 % 61.5 % black |
| Original | pass: no slider |
| Slider accessibility | partial: label and value text ("28 %") on the thumb; the tool does not show the role or the actions |
| Cancel | pass |
| Back gesture | pass with a slow pan from the left edge (the tool's fast edge swipe did not start the system back) |
| Apply to all pages | pass: panel closed in less than 0.9 s for 2 pages; both pages black and white; the spinner was too short to see |
| New page after Apply (Q27) | pass: black and white |
| Rotate after Apply | pass: stays black and white |
| Save | partial: page 1 black and white; the tool could not move the pager to pages 2 and 3 |
| Layout | 2 defects: the panel height changed with the filter (the preview moved); the debug line was between the slider and the Black and white helper |

Correction (parent, inline): the hidden slider keeps its space for Original and is hidden from the screen reader; one helper line (the Black and white text, the Auto note, or an empty line hidden from the screen reader) is always present; the debug line is last.

Not T10 points found by the check (to check by hand or at T18): "Delete" in the document "More" menu did nothing in 3 tries (a defect or a tool limit); the page viewer of a saved document did not move from "1 of 3" (a defect or a tool limit); thin horizontal lines at the top and bottom of one saved page image; Black and white at 50 % loses most light pencil marks (expected; the user can raise the threshold).

Android: not run in this attempt. Metro on the Pi stopped again at about 23:05. Both stops came about 15 to 20 minutes after the child that started Metro ended; the parent suspects that T3 stops the processes of a finished child. The next attempt keeps the Metro child alive during the check.

Device check, Android Emulator and iOS layout recheck (2026-12-13, 23:11 to 23:26; Metro stayed up while its child was alive):

| Item | Android | iOS recheck |
| --- | --- | --- |
| Action row | pass (the tool shows no hints) | — |
| Panel content | pass ("Auto uses Greyscale for this page." for the drawn page) | — |
| Preview time (limit 500 ms) | pass: open 424 ms (later opens 243 and 285 ms), changes 42 to 106 ms; median 72 ms (11 values) | open 155 ms, changes 26 to 32 ms |
| Look | pass (96.7 % pure black or white for Black and white; the rest is edge smoothing) | — |
| Black and white | pass ("Threshold", 50 %, helper line; black share 10.9 % at 5 %, 13.2 % at 99 %) | order slider, helper, debug line: pass |
| Original | pass (space stays empty) | — |
| Panel height (correction) | pass: heading at y 1788 px for all filters, pixel-identical band | pass: heading at y 461.7 pt |
| Slider accessibility | partial: SeekBar, label "Intensity, 100 %"; for Original the filtered tree has no slider, the raw tree keeps the nodes with `visibleToUser=false` (TalkBack not run) | pass: no slider node for Original |
| Cancel, system back | pass | — |
| Apply to all pages | pass: spinner, panel closed after about 1.4 to 1.5 s, pages black and white; the page image is empty for about 0.6 s after the close | — |
| New page after Apply, rotate after Apply | pass | — |
| Save | partial: page 1 black and white | — |
| Slider drag | FAIL: a horizontal pan with a short hold on the thumb at 100 % closed the panel | — |

Cause found by the parent for the drag failure (likely, not proved): at 100 % the thumb is about 16 dp from the right screen edge, in the Android back gesture area; the back acts as Cancel. Correction: the slider row has an inset of 24 dp more (`px-6`), thus about 40 dp from each edge. Recheck on the Android Emulator: see below.

Not defects of T10 (verified in the code): the document screen shows only its first page with its position ("1 of 3"), there is no pager yet (`library/ui/document-screen.tsx`); "Rename" and "Delete" in the document "More" menu and the bottom toolbar actions are placeholders with no action (`library/ui/document-toolbar*.tsx`: "The actions have no feature behind them yet"). No M1 task deletes a document; decide at T18 or with the owner. Two test documents ("Scan 13 Dec 2026, 22:57" on iOS, "Scan 13 Dec 2026, 23:12" on Android) stay on the simulators for this reason.

Android recheck of the slider drag (after the inset): pass. The thumb at 100 % ends 120 px (about 34 dp) from the right edge. 3 held pans to the left from 100 % and 2 to the right from 0 % (one ended 36 px from the edge): the panel stayed open each time and the value changed (60, 76, 87, 40, 100 %). Preview times 9 to 80 ms after an open of 283 ms. Same gesture command as the failed run. Not proved: a real finger and other gesture sensitivity settings (T18, physical phone).

T10 result: F03 and F36 meet the 500 ms limit on the iOS Simulator (maximum 155 ms) and the Android Emulator (maximum 424 ms, the first open); F35 (10 edits = 1 edit) is proved by the host tests of T10.1 and T10.2. Points for T18: TalkBack and VoiceOver on the slider (role, actions) and the filter tags; the hidden Original slider with TalkBack; the times on physical phones; the Faded text background, the Auto limits and the Whiteboard limit on real pages; the empty page image for about 0.6 s after Apply.

Earlier pending list (done): the preview time against 500 ms, Apply, Cancel and the back gesture, the accessibility tree of the slider and the filters.

Points to check later (T10.3 device check and the test set): the Faded text background can become light grey because paper pixels under the local paper estimate are no longer white (levels up to 1.0); the Auto limits; the Whiteboard limit 200.

### T10b.1 done (saved-page storage and use cases)

Route: delegated (one Codex writer, 14 files). The parent read `document-page.ts` and `replaceDocumentPage`.

- `DocumentStore.replaceDocumentPage(documentId, page)`: one transaction, guard `is_draft = 0`, the page columns without `source`, `position` kept, the old file names after the commit, no event. `pagesOf` reads only saved documents.
- `renderPage(deps, page, write)` in `render-page.ts` is the one render core; the draft and the saved store give their own write.
- `capture/application/document-page.ts`: `documentPageWithOriginal`, `openDocumentCrop`, `cropDocumentPage`, `openDocumentFilterPreview`, `filterDocument` (Q28: all pages, page by page, stops at the first failure). They share `prepareCrop`, `checkCrop`, `prepareFilterPreview`, `checkFilter` and `filterPages` with the batch use cases.
- `getDocumentDetail` gives all pages in order. The composition root runs the new edits in the one edit queue.

Evidence (Pi): RED (3 SQLite tests, the missing use cases, the missing page list); GREEN 13 new tests. `bun run test`: 713 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: exit 0. `expo export` Android and iOS: exit 0.

### T10b.2 done (document pager, editors and device check)

Route: delegated (one Codex writer, 14 files). The parent wrote the UI text and read `document-screen.tsx`, `filter-document.tsx` and the hook changes.

- Document screen: a horizontal paging list of all pages, and a row "Previous page", "<i> of <n>", "Next page". It reads the document again on focus and keeps the selected page by id (`library/application/page-selection.ts`, with the Crop and Filter rules: Crop needs the original of the selected page; Filter needs the originals of all pages). The Library already read again on focus.
- Toolbars (iOS `Stack.Toolbar`, Android Compose): "Filter" after "Crop"; both open full-screen editors. Routes `app/document/crop.tsx` and `app/document/filter.tsx` (static, next to `document/[id]`).
- `capture/ui/crop-document.tsx` gives `openDocumentCrop` and `cropDocumentPage` to `CropScreen`. `capture/ui/filter-document.tsx` hosts the preview, the failure Alert and `FilterPanel` in the dark editor theme. `useFilterPreview` takes the open and apply functions; the review screen keeps its back rule (`usePreventRemove`) in its own file.

Evidence (Pi): RED (missing module, then 2 rule tests), GREEN 6 tests. `bun run test`: 719 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: exit 0. `expo export` Android and iOS: exit 0. No `StyleSheet`, no `TODO(copy)`; one inline `style` gives each pager page the measured width (layout, with a lint comment).

Commits: `baccf37 feat(library): crop and filter pages from the document screen`, `f76eb1b docs(architecture): describe the document pager and editors`, `a4cd5d6 docs(odd): record the T10b.2 code`. Assessment after the push: medium, `review_due` false, `under_budget`.

Native build of `a4cd5d6` (MacBook, temporary clone, deleted after): Android exit 0 (11 min 31 s); iOS exit 0 (0 errors, 13 warnings).

Device check (2026-12-14, Metro on the Pi, kept alive by a watching child). Test documents: iOS "Scan 14 Dec 2026, 00:20" (3 different imported photos); Android "Scan 14 Dec 2026, 00:25" (3 camera pages in batch mode).

| Check | iOS | Android |
|---|---|---|
| Pager: page 1, "Previous page" disabled, "1 of 3", "Next page"; image label "Page 1 of 3" | Pass | Pass |
| Buttons: "2 of 3", "3 of 3", the end buttons disabled | Pass | Pass |
| Swipe in the two directions | Pass | Pass (a 400 ms pan and a fling; a very fast tool swipe moved the page in 1 of 9 tries) |
| Toolbar: "Filter" after "Crop", labels | Pass | Pass |
| Crop of page 2: still "2 of 3", page 2 changed, pages 1 and 3 have 0 changed pixels | Pass (the editor showed page 2) | Pass (the 3 camera pages look the same, thus the page in the editor is not proved) |
| Routing slip: no new step after crop and filter | Pass | Pass |
| Filter editor: "Preview of page 2 of 3", heading, 7 filters | Pass | Pass |
| Cancel and back gesture: page 2 has 0 changed pixels | Pass | Pass |
| Apply Black and white: all pages, page 2 keeps its crop | Pass (about 1.1 s; 0 % coloured pixels) | Pass, weak proof (about 1.8 s; the camera page is almost black and white already) |
| Library thumbnail after the edit | Pass | Not conclusive (at that size it looks the same as older documents) |
| Layout of the screen and the two editors | Pass | Pass |

Preview times (ms), open / Colour / Black and white / Original / Auto: iOS 63 / 40 / 24 / 24 / 25; Android 398 / 68 / 85 / 77 / 59. No red error screen.

Facts that are not defects:

- Android crop editor: after a corner moved inward, its value still said "On a page edge". This is the design: the text means "on a line that the app found" (`isOnPageEdge`, `crop-speech.ts:59`), and the corner snapped to a found line.
- When the screen does not scroll, the floating toolbar covers the closing line "This scan did not leave this phone."; the line shows fully when you scroll. The same as before T10b.

Points for T18 (screen reader check): the iOS tool showed one scroll area with the label "Previous page"; the Android tool showed the "1 of 3" text node with an empty label (the text is in the label of its parent). Check both with VoiceOver and TalkBack. Also check the first Android preview time on a physical phone.

### T11.1 done (native PDF writer and export page)

Route: delegated (one Codex writer, native and port files). The parent read `pdf.cpp`, `export-page.cpp`, the port and the adapter.

- `encodePng(image, path)` in the codec (stb, atomic write). One atomic stream writer for JPEG, PNG and PDF.
- `exportPage(inputPath, outputPath, maxWidth, maxHeight, format, quality)`: decodes a saved page, makes it smaller to fit both limits (never larger), writes JPEG (whole quality 1 to 100) or PNG, and gives the width, the height and the bytes.
- `writePdf(pages, title, outputPath)`: PDF 1.4; one page, one DCTDecode image and one content stream for each input, in order; the JPEG bytes unchanged, copied in 64 KiB blocks; the image fits inside the MediaBox, centred; `/DeviceGray` or `/DeviceRGB` from the SOF marker; the Info dictionary holds only `/Title` (UTF-16BE hex with FEFF; invalid UTF-8 is refused); xref offsets of 10 digits.
- Nitro methods `exportPage` and `writePdf` (both take `heavyJob`), generated code made again, `CMakeLists.txt` lists the new files; the iOS podspec glob takes them. The port and the adapter have the two methods.

Evidence (Pi): RED (`core/export-page.hpp` missing). GREEN `test:native` 120 checks. UBSan: 120 pass, no sanitizer error (ASan not available on this machine). `bun run specs`: 2 of 2 HybridObjects. `bun run test`: 719 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: exit 0. No new compiler warning (3 old `%lld` warnings in `core-tests.cpp`).

Commits: `c0e785b feat(image-pipeline): add a PDF writer and an export page step`, `78b5b1c docs(architecture): describe the PDF writer and the export page step`, `706145c docs(odd): plan T11 and record T11.1`. Assessment: medium, `review_due` false, `under_budget`.

### T11.2 done (export use case)

Route: delegated (one Codex writer, 10 files). The parent read `document-files.ts`, `options.ts`, `export-folder.ts` and the composition root part.

- `export/domain/options.ts`: the types, the default (PDF, Fit to image, Medium), `paperSize` (A4, Letter, Fit; landscape swap), `pixelLimits` (the image inside the paper at the dpi of the step; High keeps the page size), `JPEG_QUALITY`, `TARGET_STEPS` (High, Medium, Small, Smallest), `targetBytesFor` (1 MB = 1,000,000 bytes, rounded down), `isExportChoices`, `exportFileName`.
- `export/application/document-files.ts`: `exportDocument(deps, documentId, choices)`. It reads only `imageFile` (never `originalFile`), one page at a time, in the saved order; High PDF uses the plain copies as they are; High JPEG moves the plain copy into the export folder; other steps call `exportPage`; PDF ends with one `writePdf`. Work files go in `finally`; the export folder is cleared before each export, between two target steps and after a failure. A target size stops at the first step that fits, else gives `too-large` with the smallest size and no files.
- `export/application/choices-setting.ts`: the kept choices (one JSON setting; a missing or invalid value gives the default; an invalid write fails).
- `export/infrastructure/export-folder.ts`: `cache/export` (clear, path, move in).
- Composition root: `exportDocument` (in the one edit queue), `readExportChoices`, `writeExportChoices`.
- Name note: Oxlint refuses local module names that start with `export-` (the `expo*` import rule), thus `document-files.ts` and `choices-setting.ts`.

Evidence (Pi): RED `bun test src/export` 2 pass, 26 fail; GREEN 39 pass. `bun run test`: 756 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: exit 0. `expo export` Android and iOS (one after the other): exit 0.

Commits: `78468cc feat(export): export saved pages to PDF, JPEG and PNG`, `9b067b4 docs(architecture): describe the export module`, `f790b91 docs(odd): record T11.2`. Assessment: medium, `review_due` false, `under_budget`.

### T11.3 done (export sheet and device check)

Route: delegated (one Codex writer, 10 files; a first run stopped before any edit because the root layout was not an allowed file). The parent wrote the UI text and read `export-sheet.tsx` and `sheet-text.ts`.

- Route `document/export` in the root stack: a native form sheet (`fitToContents`), the header hidden, the heading "Export" in the sheet; a native grabber on iOS and a theme grabber on Android; the sheet scrolls, at most 90 % of the screen height.
- "Share" (iOS and Android toolbars) opens the sheet. Groups "Format", "Page size" (PDF only; image files use Fit to image and the kept PDF page size does not change) and "Size"; the field "Largest file size" (MB, point or comma) for "Target size"; "Export" with a spinner; the result lines, the two failure Alerts and the `Export: <n> ms` line (only with `__DEV__`). The pure logic is in `export/application/sheet-text.ts`.
- A second export cannot start, and the sheet cannot close, while an export runs. A change to a control clears the result.
- Parent fix: the field error shows only after the person types (no error on an empty field; Export stays disabled).

Evidence (Pi, before the parent fix): RED (missing `./sheet-text`); GREEN `bun test src/export` 46 pass. `bun run test`: 763 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: exit 0. No `StyleSheet`, no `TODO(copy)`. `expo export` Android and iOS: exit 0.

Commits: `6f18a64 feat(export): open an export sheet from the document screen`, `38f742c docs(architecture): describe the export sheet`, `82ac860 docs(odd): record the T11.3 code`.

Native build of `82ac860` (MacBook, temporary clone, deleted after): Android exit 0 (6 min 12 s); iOS exit 0 (0 errors, 13 warnings).

Device check (2026-12-14, Metro on the Pi). Test documents of 10 pages: iOS "Scan 14 Dec 2026, 02:00" (10 different imported photos); Android "Scan 14 Dec 2026, 02:10" (10 camera pages). File checks with `python3` on copies of the files in the app cache (`simctl get_app_container`, `adb run-as`), deleted after.

| Check | iOS | Android |
|---|---|---|
| Sheet: heading, groups, Export; first time PDF, Fit to image, Medium; grabber | Pass (about 90 pt of empty space below Export) | Pass |
| PDF Medium, 10 pages, 3 runs (limit 5,000 ms) | Pass: 700, 643, 603 ms; 4.7 MB | Pass: 535, 361, 374 ms; 0.3 MB |
| PDF file: `%PDF-1.4`, `/Count 10`, title decodes to the document title, no other metadata key, long edge 841.8898, page 1 renders | Pass | Pass (MediaBox `588.007407 841.8898`) |
| High and Small: Small < Medium < High | Pass: High 17.0 MB in 100 ms; Small 2.3 MB in 545 ms | Pass: High 0.3 MB in 201 ms; Small 0.2 MB in 307 ms |
| A4 and Letter: MediaBox, landscape swap, image centred | Pass (690 and 636 ms) | Pass (357 and 316 ms) |
| JPEG Medium: helper line, no page size, "The 10 files are ready.", names "- 1.jpg" to "- 10.jpg", no EXIF, PDF page size kept | Pass (4.7 MB, 762 ms) | Pass (0.2 MB, 425 ms) |
| PNG Small: 10 files | Pass (31.0 MB, 2,057 ms) | Pass (0.9 MB, 417 ms) |
| Target size: no error when empty; `abc` gives the error; `0,1` gives the Alert and no file stays; the smallest value fits; `50` uses High | Pass (smallest 1.0 MB; 1.0 gives 0.9 MB) | Pass (smallest 0.2 MB; 0.2 gives 195,902 bytes) |
| Kept choices after close and open | Pass | Pass |
| The sheet stays open during an export | Pass (PNG High 6,273 ms; swipe and tap outside) | FAIL: system Back closed the sheet during a PNG High export (2 times); the files were still made. Fix below; recheck pending |
| Accessibility: field label; heading role | Field pass; heading not run (the tool shows no traits) | Pass |
| Layout: cut text, overlap, keyboard | Pass (the field and Export stay above the decimal keyboard) | Pass; keyboard not run (the emulator shows no software keyboard) |

Fix (parent, inline): while an export runs, `export-sheet.tsx` takes the Android Back event (`BackHandler`, returns true) and sets `gestureEnabled: false` on the sheet. On Android, `usePreventRemove` did not stop Back on a form sheet.

Recheck 1 (MacBook, the JS fix through Metro, no new build): Android Back during an export: pass (3 runs of about 1.2 s; Back after the export closes the sheet). iOS swipe and tap outside during a PNG High export (4,868 ms): pass. Android swipe down during an export: FAIL; the sheet closed and LogBox showed "The screen 'document/export' was removed natively but didn't get removed from JS state…". Cause: the Android form sheet of react-native-screens is always hideable and draggable (`SheetDelegate.kt:211-214`); no screen option stops it, and `usePreventRemove` comes after the native dismissal.

Fix 2 (parent, inline): `usePreventRemove` only on iOS. On Android a swipe closes the sheet during an export, and the export ends in the edit queue (its files stay in the export folder until the next export; T12 adds the clean-up). Back stays blocked on Android.

Recheck 2 (MacBook, fix 2 through Metro, screen videos for the timing): Android swipe down during an export: pass, 3 runs (the sheet closes, no LogBox, the document screen works); "Share" again opens the sheet with the kept choices and an export runs to the end: pass; Android Back 2 times during an export of 1,734 ms: pass; iOS slow swipe during a PNG High export (4,846 ms): pass (the sheet comes back; "The 10 files are ready."). No LogBox, no red screen.

Points for T18: the TagGroup `accessibilityLabel` shows as no element on either system (the visible headings "Format", "Page size", "Size" name the groups); on iOS the helper "From 0.1 to 100 MB." turns red in the error state; on Android the selected chips look almost the same as the unselected chips; the empty space below Export on iOS; the PDF margins on A4 and Letter are not painted (transparent in a `sips` render, white in normal viewers).

Commits: `98ac855 fix(export): keep the export sheet open during an export`, `490b2a7 docs(odd): close T11 with the device checks`. Assessment: medium, `review_due` false, `under_budget`.

### T12.1 done (fixed routes, event rule and slip texts)

Route: delegated (one Codex writer, 17 files). The parent read `document-detail.ts`, `destination-line.ts` and migration 3.

- `RouteKind` has `share`; `SHARE_SHEET_ROUTE_ID = "share-sheet"`, `FOLDER_ROUTE_ID = "folder"`. Migration 3 inserts the two fixed rows (host ""). Schema version 3; the schema check uses its own route id, thus no collision.
- `export/infrastructure/sqlite-routes.ts`: the SQLite `RouteRepository` (routes in id order; an unknown kind is refused; no default route in M1). It replaces the sample routes (`sample-routes.ts` removed). The scan line says "Stays on this phone"; when the library does not open, it makes no statement.
- Slip: "Shared through the share sheet" and "Saved to a folder that you picked", with the time only; the closing line joins the share, folder and other-route sentences in that order, each one time. The Library tags come from the short names ("Phone → Share sheet", "Phone → Folder").
- `export/application/record-export.ts`: `recordShare` and `recordSave` append one `exported` event (fixed route, host "") and set `documents.route_id` in the same transaction. The composition root exposes them (T12.2 calls them).
- The start clean-up also empties the export folder.

Evidence (Pi): RED (migration and schema tests 10 fail; start and scan line 2 fail; slip 8 fail; the new repository and event tests fail). GREEN focused 301 pass. `bun run test`: 777 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: exit 0. `expo export` Android and iOS: exit 0.

Commits: `8719861 feat(export): record shares and saves on the routing slip`, `4ee6f7c docs(architecture): describe the fixed routes`, `fb33aa0 docs(odd): plan T12 and record T12.1`. Assessment: medium, `review_due` false, `under_budget`.

### T12.2 done (share, save to folder and device check)

Route: delegated (one Codex writer, 12 files). The parent wrote the UI text and read `share-save.ts` and the composition root part.

- `expo-sharing` 58.0.24, with no config plugin (the plugin is for receiving shares). `expo install` exited 1 only because it could not write the plugin into `app.config.ts`; the package is installed.
- Ports `ShareSheet`, `FolderPicker`, `FolderFiles` and their adapters (`export/infrastructure/share-save.ts`). Copy into the picked folder with no JS buffer: Android `File.move(directory, { overwrite: false })` (a native stream into the SAF tree); iOS `File.copy(target, { overwrite: false })` (`FileManager.copyItem`). Expo refuses an existing name before the Android provider can number it (`CopyMoveStrategy.kt:172`), thus the app adds " (2)", " (3)" on both systems (`freeFileName`).
- `export/application/share-save.ts`: `shareDocument` (export, then the share sheet, then `recordShare`, then the folder is emptied) and `saveDocument` (export, the picker at `export.lastFolder`, the copies, a rollback of the copies on a failure, then the setting, `recordSave`, the folder emptied). A cancel or a closed screen writes no event.
- Queues: the export stays in the edit queue (`inBatchOrder`); a second queue `inExportOrder` keeps one share or save job at a time on the export folder; the edit queue is free while a system sheet is open.
- Sheet: "Share" and "Save to folder"; the line "To share more than one image, save them to a folder." with Share disabled; the sheet closes after a share or a save ("The file is saved." / "The files are saved." to the screen reader); the Alerts "The share sheet did not open" / "No file was shared. Try again." and "The files were not saved" / "No file was saved. Try again.".

Evidence (Pi): RED focused 83 pass, 14 fail; GREEN 100 pass. `bun run test`: 794 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: exit 0. No `StyleSheet`, no `TODO(copy)`. `expo export` Android and iOS: exit 0.

Commits: `7af9837 chore(mobile): add expo-sharing`, `162c239 feat(export): share a document or save it to a folder`, the architecture commit, `0de7840 docs(odd): record the T12.2 code`.

Native build of `0de7840` (MacBook, temporary clone, deleted after): Android exit 0 (3 min 38 s); iOS exit 0 (0 errors, 13 warnings).

Device check (2026-12-14, Metro on the Pi). Documents: iOS "Scan 14 Dec 2026, 02:00" (10 different pages) and a new 1-page "Scan 14 Dec 2026, 10:33"; Android "Scan 14 Dec 2026, 02:10" (10 camera pages; all 10 page images are the same, a fact of the test data, proved in the source PDF) and a new 1-page "Scan 14 Dec 2026, 10:34".

| Check | iOS | Android |
|---|---|---|
| "Share" (primary) and "Save to folder"; the scan line "Stays on this phone" | Pass | Pass |
| JPEG and PNG with 10 pages: Share disabled with the line; PDF and 1-page images: Share enabled | Pass | Pass |
| Share PDF: one file in the share sheet; the sheet closes; step "Shared through the share sheet" with the time; the Q16 closing line; tag "Phone → Share sheet"; the export folder empty | Pass (saved to Files: 4,256,758 bytes, 10 pages, opens) | Pass (no local target in the share sheet, thus closed) |
| Share closed with no target: the event is still written (Q30 rule 5); the folder empty | Pass | Pass |
| Save PDF to a new folder "Scans": step "Saved to a folder that you picked", the full closing line, tag "Phone → Folder", the file is there with 10 pages | Pass | Pass (252,272 bytes, opens with 10 pages) |
| Save again: the picker opens at "Scans"; " (2).pdf"; the first file unchanged | Pass | Pass (Android asks "Allow" for the folder at each pick) |
| Save JPEG Small: 10 files "- 1.jpg" to "- 10.jpg"; again: " (2)" names; the export folder holds the files only while the picker is open | Pass | Pass |
| Picker cancel: the sheet stays, no message, no step, the folder empty | Pass | Pass (Back goes up one folder first) |
| After an app restart the picker opens at the last folder | Pass | Pass |
| Screen reader announcement after a save | Not run (the tool cannot see it) | Not run |
| Layout | Pass | FAIL: with the document screen at the top, the sheet opened short and cut the buttons; it did not grow |
| Nextcloud as a document provider | Not run (no Nextcloud app; no store install) | Not run |

No LogBox, no red screen. The test saved files were deleted on both devices.

Fix (parent, inline): on Android the export sheet uses a fixed detent of 90 % (`_layout.tsx`); iOS keeps `fitToContents`. Cause: the Android sheet keeps the height of its first content (before the choices load).

Recheck (MacBook, through Metro): at 90 % all controls and both buttons showed with no scroll (5 opens at the top, PDF, JPEG, Target size, the 1-page document; Back and swipe close the sheet; iOS still fits), but 44 to 51 % of the sheet was empty for short content. The tallest content (PDF with a target size) used about 64 % of the screen, thus the parent set 70 %. Recheck at 70 % (Pixel 10 Pro emulator, the sheet is 1,889 px high): both buttons show with no scroll in all states; empty space 9.2 % (PDF with Target size), 11.7 % (JPEG with Target size), 28.2 % (PDF Medium), 30.8 % (JPEG Small, 10 pages), 36.5 % (JPEG Small, 1 page); Back and swipe close the sheet; no LogBox. Smaller screens or a larger font scroll inside the sheet (not checked on a device).

Facts that are not defects: the `Export: <n> ms` line shows only with `__DEV__`; the export choices are kept only after an export (they are written when the person exports).

Points for T18: Nextcloud (or another network document provider) on a physical phone; the TalkBack and VoiceOver announcements after a save.

### T13.1 done (blur and glare measures)

Route: delegated direct (one Codex writer; 2+ non-trivial files, C++ and Nitro). Parent: readback of `quality.cpp` and `process.cpp`, one comment correction, the architecture paragraph.

- `cpp/core/quality.{hpp,cpp}` `pageQuality(page)`: a grey copy of the crop (`grayCopy`, now shared with `detectionImage`, 640 px long edge or less); `frameSharpness` on the full copy; blurry when the sharpness is less than 0.18. Glare: the share of pixels that are 255 with four neighbours of 254 or more; glare when more than 0.80 %. When more than 10 % of the page is 254 or more, the paper itself is near white and glare stays off.
- `processPhoto` runs it on the crop before `applyFilter`. `PageRun`, Nitro `PipelineRun`, `ports.ts` and the adapter carry `blurry` and `glare`. Generated code made again; `CMakeLists.txt` lists `quality.cpp`.
- `bun run quality` (`cpp/tools/quality.cpp`, `run-quality.ts`): the 100 photos with their marked corners; blurred copies (Gaussian, sigma 2.5 px at 1,024 px, before the crop); glared copies (a soft saturated spot, 2 % of the page area, seed 31). Result: normal photos blur 1.0 %, glare 0.0 %, any 1.0 % (target 5 % or less); blurred copies found 100 % (glare 0 %); glared copies found 100 % (blur 1.0 %). Mean time of the measure: 4.32 ms per page on the Pi.
- RED: two new native checks failed (`core-tests.cpp:2213`, `:2218`). GREEN: `test:native` 121 pass; UBSan 121 pass, no errors (three old `%lld` warnings at `core-tests.cpp:1048`, also in HEAD). `bun run accuracy` (root): 43.6 %, unchanged. `bun run test` 794 + 14 + 41 pass. Typecheck, lint, `format:check`, `git diff --check`: pass (writer runs).
- Known limits: the figures are for defects made by code, not for real blur or glare; a glare spot larger than about 10 % of the page is not flagged (the near-white paper rule). The device check in T13.2 checks real photos. The measure time is not in any stage time of `PageRun`.
- Commits: `4bbac54` feat(image-pipeline), `ded052b` docs(architecture), `d291581` docs(odd); pushed `3d30947..d291581`. Review assessment: medium, `review_due` false, `under_budget` (7,639 lines). Mirror SHA-256 match (`73511a05…`).

### T13.2 code (quality warning in the app)

Route: delegated direct (one Codex writer; 19 files). Parent: review of the strings and the review screen, the three schema-check expectations (version 4), the architecture paragraph.

- Migration 4: nullable `pages.quality` (`blur`, `glare`, `both`, `kept`); existing pages get no value. Not in `crop_quad`, not in the saved document model.
- Capture and photo import set it from `PipelineRun`. A crop change sets it again unless `kept`. Filter and turn keep it (the crop area does not change). Retake measures the new photo (the page id stays, the file name changes, so a stale "Keep page" does nothing). The save transaction clears it.
- Strip: one mark per page; the Q20 mark wins. Review: the Q20 warning first; then the quality Alert with the Q31 texts; the button "Keep page" (hint "Removes the quality warning for this page.") next to the existing "Retake". Failure text: "The app could not remove the warning" / "The page did not change." Screen-reader labels: "Page N of M. The page is not sharp." (and the glare and both forms).
- RED: focused 197 pass / 20 fail. GREEN: 217 pass. `bun run test` (writer): 808 pass, 3 fail (`schema-check.test.ts` expected version 3; corrected by the parent). Parent rerun through a child: 811 + 14 + 41 pass, 0 fail. Typecheck, lint, `format:check`, `git diff --check`, both `expo export`: pass (writer).
- Commits: `208a526` feat(capture), `fbb8e3a` docs(architecture), `b9d3356` docs(odd); pushed `d291581..b9d3356`. Review assessment: medium, `review_due` false, `under_budget` (7,987 lines). Mirror SHA-256 match (`6428b3bd…`).

### T13 device check (build b9d3356, 2026-12-14 build, 2026-12-16 check)

MacBook child (Claude Opus 5.5, high). Native build from a temporary clone: Android 190 s (the first try failed with "SDK location not found"; `ANDROID_HOME` set for the command), iOS 263 s. Metro on the Pi. Test photos made by a Core Image script from one test-set photo (grid paper on brown): normal, blur (Gaussian, 2.5 px at 1,024 px), small glare spot (about 2 %), blur and glare, large glare spot (about 15 %), no page edges (inner crop, blurred). One batch of 6 pages on each system. A second photo (a page on tiles) was not usable: the app found no page edges, also on the normal copy.

| # | Check | iOS | Android |
|---|---|---|---|
| 1 | Normal photo: no mark, no Alert, no "Keep page" | pass | pass |
| 2 | Blur: mark, exact text, "Retake" and "Keep page" | pass | pass |
| 3 | Small glare: exact text | pass | pass |
| 4 | Blur and glare: exact text | pass | pass |
| 5 | Large glare (15 %) | no warning (known limit) | no warning (known limit) |
| 6 | No page edges: only the Q20 warning; after the crop, the blur Alert | pass | pass |
| 7 | Keep page: Alert, button and mark go; not back after a crop change, a filter change ("Apply to all pages") and a restart; other pages keep their marks | pass | pass |
| 8 | Strip label "Page 2 of 6. The page is not sharp." | pass | pass |
| 9 | Retake measures the new photo | not run (no camera) | not conclusive: the new photo (virtual scene) was sharp with no glare, and the warning went; a good photo cannot show the difference between "measured again" and "cleared" (unit tests cover the rule) |
| 10 | Saved document: no quality mark or Alert | pass | pass |
| 11 | `__DEV__` filter preview time | 169 ms Auto, 31 ms Colour | 683 ms Auto, 122 ms Colour |

Observations (not T13 defects):
- The filter makes the area around a saturated glare spot darker (a grey square halo on iOS, a dark ring on the Android thumbnails). Input for T14 (shadow removal works on the same light correction).
- More → Rename and More → Delete in the document toolbar have no action (no handler in `document-toolbar.tsx` and `document-toolbar.android.tsx`); Sign and Text also have none. This is the known open owner point (no M1 task deletes a document). Test documents stay: iOS "Scan 16 Dec 2026, 15:17", Android "Scan 16 Dec 2026, 15:22" (6 pages each).

Clean-up: Android test photos removed (media scan done); iOS Photos copies stay (no tool removes them); the relay and `adb reverse` stopped; the clone and the photo folder deleted; `/Users/pulgueta/dev/devicescan` not used.

Points for T18: real blur and glare on a physical phone; a glare spot larger than 10 % of the page gives no warning; the inert toolbar actions (Rename, Delete, Sign, Text).

### T14.1 done (shadow step, 4 rounds)

Round 1 (Codex writer, not committed): `cpp/core/shadows.{hpp,cpp}` (a paper estimate on a grid of `clamp(longEdge / 160, 5, 32)` px, clipped pixels left out, 3 x 3 maximum then 5 x 5 minimum, then today's enhancement); `removeShadows` on `process` and `previewFilter` (Nitro, port, adapter; app callers pass `false`); `bun run shadows`. Figures: the 5 shadow photos pass (a) and (b); hard-shadow copies 73/78; glare copies 99/100 (worst halo 8); added time on the Pi 21 ms (preview), 126 ms (full page). `test:native` 126 pass, UBSan pass, `quality` and `accuracy` unchanged, `bun run test` 811 + 14 + 41, typecheck, lint, format pass.

Parent visual check (before/after sheets, input | off | on): plain text pages with a hand or phone shadow come out very well, with small specks along the shadow edge; but the step destroys colour and pictures (a yellow area becomes white, light-blue charts become outlines, a magazine photo becomes noise, a dark blue card becomes posterized blotches; its dark share falls from 75 % to 37 %). The Q32 measures reward this, so they cannot find it. Not accepted.

Round 2 (running): relight only areas that look like paper in shadow (paper colour, darker, smooth), light level only, edge-aware gain, today's correction where not sure. Parent guard measures added to `bun run shadows` (the Q32 limits stay): (d) on copies made by code, on(shadowed) vs on(original) differ by 4 levels or less outside the shadow and 12 or less inside; (e) on 95 or more of the 100 photos with no added shadow, on vs off differ by 4 levels or less, the dark share falls by 2 points or less and the colour saturation by 5 % or less. New sheets for a parent visual check.

Round 2 result (Codex writer, resumed by itself after the usage limit): content is safe ((e) 97/100; the blue card keeps its 75.4 % dark share; colour and pictures keep their look), the letter with a real shadow is clean, but shadows on coloured or illustrated pages stay: (a) 1/5 real, 43/78 copies; (b) 55/78 copies; (c) 86/100; (d) 25/78. Letters along a hard shadow edge look heavier. Added time on the Pi: hard shadow 47 ms preview, 228 ms full page. `test:native` 131, UBSan pass, `quality`, `accuracy` unchanged, `bun run test` 811 + 14 + 41, typecheck, lint, format pass.

Design review (Fable 5.2, read-only, 2026-12-16): (a) counts flat coloured blocks as paper (`tools/shadows.cpp:199-209`); (b) takes the 10th percentile as ink in blocks with less than 10 % ink (`:201-205`); (c) compares ring and far area on picture content (`:232-236`); (d) is correct; (e) counts the 5 shadow photos, which must change. Method proposal: light from paper cells only (75th percentile per cell, colour ratios, texture), a page gate (15 % or more lit paper), dark components accepted as light only when soft or large and flat, content cells take the gain of the nearest paper cell (path cost), a smooth gain field with a step at the edge, one gain for the 3 channels, never below 1, a closing at the edge band so ink and paper get the same gain. Owner decision Q33: paper-background scope.

Round 3 (next): the Fable method, the measure corrections of Q33, (e) on the 95 photos with no shadow label (90 or more must pass, the same 5 allowed failures). Real shadow photos marked by eye: paper background PXL_20250802_180249681 (form), PXL_20251016_111255927 (chart page), PXL_20251018_141300711 (flyer), PXL_20251019_082254399 (letter); no paper background PXL_20251014_125938388 (green magazine page).

Round 3 result (Codex writer, the review method with tuned constants: 19 % lit paper, soft groups of 0.5 % or more, flat groups of 4 % or more with flatness 0.38 or less and a hard share over 2 % or a light of 60 % or less; closing radius `clamp(longEdge / 320, 4, 32)`, no blur before it): no damage found (no-paper pages 9/9 with grey difference 0; (e) 91/95, required 90); real paper photos (a) 3/4, (b) 4/4 (the flyer is not corrected; the chart page keeps a light strip); paper copies both 30/70, (d) 25/70; glare (c) 87/88 paper, 9/12 no paper. Added time on the Pi: no shadow 13 ms preview, 18 ms full; hard shadow 38 ms, 159 ms. `test:native` 135, UBSan pass, `quality` and `accuracy` unchanged, `bun run test` 811 + 14 + 41, typecheck, lint, format pass. Parent visual check: letters keep their weight; small blocky steps along some shadow edges (the letter, the text copies). Owner decision Q34.

Round 4 (Codex writer): the edge band covers 5 x 5 cells; the four local gains are interpolated and the gain at the band border is limited. Diagonal-edge test: RED (largest step 30, limit 12; darkest paper 170, minimum 188), GREEN (largest step 1; paper 199 to 201). All round-3 pass counts are the same; the largest contrast loss went from 0 % to 0.63 % (real paper) and from 24.94 % to 25.13 % (copies), with no new failure. Added time on the Pi: no shadow 13 ms preview, 11 ms full; hard shadow 66 ms preview, 342 ms full (largest total 1,106 ms, limit 1,500). `test:native` 136, UBSan pass, `quality` and `accuracy` unchanged, `bun run test` 811 + 14 + 41, typecheck, lint, format, `git diff --check` pass (writer). Parent visual check (2x crops): no grid steps on the text copies; on the real letter a faint grey outline of the old shadow stays, much lighter than with the switch off. Accepted for M1 under Q34.

Known gap (Q34, for a later milestone): limits (a) to (d) are not met on the code-made copies (paper copies both 30/70, (d) 25/70); the flyer shadow is not corrected; the chart page keeps a light strip; shadows over pictures, coloured areas and cards stay. Points for T18: real hand and phone shadows on a physical phone; the faint outline at a soft shadow edge; the full-page time with a hard shadow on a slow phone.

Commits: `dffe312` feat(image-pipeline), `b89421e` docs(architecture), `dacd891` docs(odd); pushed `073dc09..dacd891`. Review assessment: medium, `review_due` false, `under_budget` (9,263 lines). Mirror SHA-256 match (`6158e170…`).

### T14.2 code (shadow switch in the app)

Route: delegated direct (one Codex writer; 19 files). Parent: review of the strings and the switch markup, the architecture lines.

- New captures, imports and added pages start with `removeShadows: true` (`library/domain/page.ts`); a retake keeps the page value; stored pages keep their value (no migration).
- Every render path (capture, import, retake, crop, rotate, filter, saved-document crop and filter) and the preview pass the page value to `process` and `previewFilter`.
- Filter panel: a HeroUI Native `ControlField` switch "Remove shadows" with the description "Changes only this page." (`capture/application/filter-panel.ts:26-27`), role switch, checked and disabled state; hidden for Original (its space stays; hidden from screen readers and not pressable). Apply: filter and intensity for all pages, the switch for the previewed page only; a switch-only change renders only that page; Apply stops before any write if the previewed page is gone.
- Save: `shadowsRemoved` true when at least one non-Original page has the switch on.
- RED: focused 150 pass / 16 fail. GREEN: 166 pass. `bun run test` 817 + 14 + 41; typecheck, lint, `format:check`, `git diff --check`, both `expo export`: pass (writer).

Commits: `b243a00` feat(capture), `c01fda4` docs(architecture), `31498e3` docs(odd); pushed `dacd891..31498e3`. Review assessment: medium, `review_due` false, `under_budget` (9,530 lines).

### T14 device check (build `31498e3`, 2026-12-16)

MacBook child (Opus 5.5 high), Metro on the Pi. Android build 187 s, iOS 428 s, both exit 0. Photos: letter PXL_20251019_082254399, form PXL_20250802_180249681, magazine PXL_20251014_125938388, one plain page.

| Check | iOS | Android |
|---|---|---|
| 1 Default on, exact texts, shadow removed | Texts exact, on. No effect with no crop (the app did not find the page edges; the cloth around the page is not paper, Q33). After a manual crop: shadow removed | Same |
| 2 Preview off / on (Auto, cropped) | Pass; 24 / 24 ms | Pass; 66 / 85 ms |
| 3 Hidden for Original | Pass (not in the tree; a tap has no effect) | Pass (not visible, disabled) |
| 4 One page only | Pass | Pass |
| 5 Magazine page, on vs off | Pass (difference 0.0) | Pass (difference 0.0) |
| 6 Screen reader | Pass: role switch, label, value 1/0 (hint not visible to the tool) | **Fail: 3 stops** (group, description, inner switch "on"/"off") |
| 7 Retake keeps the setting | Not run (no camera) | Pass |
| 8 Slip "Cleaned on this phone. Shadows removed." | Pass | Pass |
| 9 Saved-document editor | Pass | Pass |
| 10 Switch off: no "Shadows removed" | Pass | Pass |

Other findings: the form page keeps a wavy grey line along the old shadow edge (both systems; also in round-4 sheet 6). On iOS, Auto chose Greyscale with the switch off and Colour with it on (cropped letter). On Android, a crop-handle drag that starts at the screen edge starts the system back gesture (points for T18). Test documents stay: Android "Scan 16 Dec 2026, 18:57" and "19:10"; iOS "Scan 16 Dec 2026, 19:12" and "19:22"; the iOS Photos copies stay. Clean-up done.

Parent correction: round 3 and round 4 were reported to the owner as "no damage found". That was wrong: the parent did not look at every sheet. The 4 failures of (e) are 4 photos of one magazine cover (IMG_20250717_201253, 201457, 201542, 201627; sheets 11 and 12). With the switch on, the light-blue sky counts as paper in a shadow: the sky becomes white and parts of the title "VELO25" and "NOUVEAU" are erased. Owner decision Q35. Rule from now on: the parent looks at every sheet before a visual acceptance.

Android screen-reader fix (Codex writer, not committed): HeroUI Native puts the indicator props on a wrapper view, not on the default inner switch (`heroui-native/src/components/control-field/control-field.tsx:199-218`). `filter-panel.tsx` now gives an explicit `Switch` child (it gets the state from the field context) with `accessible={false}` and `aria-hidden`, and hides the label and description views. Expected: one element on Android. RED/GREEN exception: no component test renderer in the repository. `bun run test` 817 + 14 + 41, typecheck, lint, format, `git diff --check`, Android `expo export`: pass (writer). Device check pending.

### T14.1 round 5 (Q35)

Two changes only: a group counts as a shadow only when it darkens red, green and blue by the same ratio; a smooth gain across soft shadow edges. Pass: the 4 cover photos give the same output as off, the real shadow results of round 4 stay, and the parent finds no damage on any sheet. Else new pages start with the switch off for M1, with no more rounds.

Result (Codex writer): **fail**. A group is rejected when the mean per-cell spread of its R, G, B ratios to the lit reference is more than 0.04 (covers 0.041 to 0.069; real shadows: letter 0.012, form 0.020, chart 0.038). The correction extends 24 cells past a group and decreases in the outer half. Pass: the 4 covers are byte-identical to off; (e) 95/95; no-paper 9/9; time (largest 136 ms preview, 1,210 ms full). Fail: real paper (b) 3/4 (form contrast 108.62 to 105.32, a loss of 3.04 %); paper copies both 24/70 (round 4: 30), (d) 20/70 (25). Parent check of every sheet with an off/on difference (sheets 05 to 09, `form-2x`, `edges-2x`; all others byte-identical): the wavy line on the form is gone, but on the hard-shadow text copies (sheet 05) white cuts go through the letters along the shadow edge. Native 138, UBSan, `quality`, `accuracy`, `bun run test`, typecheck, lint, format: pass (writer).

Decision under Q35: no more rounds; new pages start with the switch off for M1. The parent keeps the round-4 step (committed in `dffe312`) and drops the round-5 change, because round 5 cuts letters, the main content of a scan, while the round-4 damage is on photos with a colour gradient, which the person sees in the preview after turning the switch on. The round-5 diff is kept outside the repository (`$HOME/.cache/devicescan-tmp/r5/round5.patch`) for a later milestone. Other finding: the switch also turns on the glare exclusion in the paper-level estimate (`cpp/core/enhance.cpp:22`), so a landscape glare copy changes with the switch on (sheet 06).

Known gap for a later milestone (with Q34): the colour-gradient false shadow (the 4 covers), the wavy line at soft edges, and the limits (a) to (d) on copies. Spec F29 asks for Auto to remove shadows; in M1 the person turns the switch on for a page.

Commits: `c56bbd8` fix(capture) (one screen-reader stop), `5d7d614` fix(library) (default off; 12 tests changed, RED 12 fail, GREEN), `f41a976` docs(architecture), `1c24f05` docs(odd); pushed `31498e3..1c24f05`. Checks (writer): `test:native` 136 after the restore, `bun run test` 872, typecheck, lint, format, `git diff --check`, Android `expo export`: pass. Review assessment: medium, `review_due` false, `under_budget` (9,563 lines).

### T14 device re-check (commit `1c24f05`, JavaScript only, 2026-12-17)

MacBook child (Opus 5.5 high), Metro on the Pi; the installed build `31498e3` has the same native code. Letter photo, crop set by hand (the app did not find the page edges).

| Check | iOS | Android |
|---|---|---|
| 1 New page: switch off, shadow in the preview | Pass (value 0) | Pass (checked false) |
| 2 On removes the shadow, off brings it back; Apply keeps on | Pass | Pass |
| 3 Screen reader | Pass: one element (Switch "Remove shadows", value 0/1); no inner element | One focusable element (Switch "Remove shadows", checked false/true). The tool tree also lists 3 children that are not focusable and not clickable: 2 texts and the inner switch "on"/"off" (before the fix the inner switch was focusable). TalkBack not run |
| 4 Original hides the switch | Pass (no node) | Pass on screen and in the interactive snapshot; the raw tree keeps the nodes with `visibleToUser=false` (the Intensity nodes do the same) |
| 5 Slip: "Shadows removed" only with the switch on | Pass | Pass |

Parent reading of check 3 and 4 on Android: the raw tree of the tool also lists nodes that are hidden from accessibility services (check 4 shows hidden nodes, which have `importantForAccessibility="no-hide-descendants"`). The defect of the first check, a focusable inner switch, is gone. What TalkBack says and where it stops is a point for T18 (TalkBack on a phone).

Other observation (both systems): with the switch on, the Auto line changes from "Auto uses Greyscale for this page." to "Auto uses Colour for this page." (the colour decision runs after the shadow step). Point for T18. Test documents stay: iOS "Scan 17 Dec 2026, 02:24" and "02:27"; Android "Scan 17 Dec 2026, 02:28" and "02:32". Clean-up done (pushed photo removed, relay and reverse stopped, clone deleted).

T18 points from T14: TalkBack stops and speech for the switch; real hand and phone shadows on a physical phone; the Auto colour decision that changes with the switch; a crop-handle drag at the Android screen edge starts the back gesture; the full-page time with a hard shadow on a slow phone.

## Work location (since 2026-12-13)

Owner order of 2026-12-13: the code lives on the Raspberry Pi (T3 environment "mcqueen"); the work thread there uses Opus 5.5 at high effort. The MacBook is only for the iOS Simulator and the Android Emulator. The branch `feat/m1-capture-to-pdf` is on `origin` (the owner selected GitHub as the transfer path between the two machines). `main` does not change, and no pull request is opened without an order. A native build for the simulators uses a temporary copy of the code on the MacBook, deleted after the build.

### Base on the Raspberry Pi and test fidelity (2026-12-13)

Route: the parent edited 4 files inline (small, understood); Codex children ran each command, because the work thread on this machine has no shell tool. Commits: `chore(repo): ignore the .atl folder`, `test(storage): drop the event trigger in the table rebuild test`, `test(storage): stop a test sql batch at the first failed statement`.

Base at `90aa45d` on the Pi (Linux arm64, Bun 1.4.3), before the changes: mobile 657 pass, 2 fail; 14 + 41 pass; typecheck and lint exit 0; `format:check` failed only on the untracked `.atl/` folder; `test:native` 103 checks pass; `accuracy` 43.6 %, 54 no outline, 3 wrong; `expo export` for the two systems exit 0 (Android 91 s, iOS 79 s, about 6.6 GiB peak memory of the host).

Cause of the migration failure (verified):

- Bun on Linux links SQLite 3.53.4 statically; on macOS bun:sqlite uses the Apple SQLite (`node_modules/bun-types/sqlite.d.ts`). The phone uses SQLCipher 4.17.0 with SQLite 3.53.3 (expo-sqlite 58.0.18, `vendor/sqlcipher/sqlite3.c`); its build sets no `SQLITE_DEFAULT_LEGACY_ALTER_TABLE`.
- With `legacy_alter_table = OFF` (the default of SQLite 3.26 and later), `ALTER TABLE documents_new RENAME TO documents` checks the full schema. After `DROP TABLE documents`, the trigger `document_events_no_delete` names a table that does not exist, and the rename fails: `error in trigger document_events_no_delete: no such table: main.documents`. With `legacy_alter_table = ON` the rename passes.
- The test adapter did not show that error. `Database.run()` of bun:sqlite 1.4.3 continues after a statement that fails when it runs, and gives no error (a duplicate key, the rename). A prepare error (an unknown table) does stop it. Thus the runner found only "2 broken references". expo-sqlite on the phone stops at the first error.
- Only a test makes a table again. The app migrations 1 and 2 have no table rebuild, thus no app defect today. A future rebuild of `documents` on the phone would fail in the same way.

Corrections:

- The rebuild test drops the trigger first and makes it again after the rename, and proves that a delete of an event is still refused. The doc comment of `migrate()` tells the rule for each future rebuild.
- The test adapter runs the statements of a batch one at a time and stops at the first error. A trigger body (semicolons inside `BEGIN ... END`) stays one statement. Limit: a semicolon in a comment or a string of a batch is not supported. New test file `shared/test-support/bun-sql-database.test.ts`.
- `.atl/` (a local skill index) is in `.gitignore`; Oxfmt reads `.gitignore`.

Evidence (Pi):

- RED: the new adapter test failed ("expected UNIQUE constraint failed, got undefined"); the rebuild test failed before the trigger change (12 pass, 1 fail).
- GREEN: adapter test 2 pass; migration tests 13 pass. `bun run test`: 661 + 14 + 41 pass, 0 fail. Typecheck, lint, `format:check`: exit 0.
- The photo import case ("imports a photo into the batch, then saves it as a document with a thumbnail and a routing slip") passed the 5 s limit 3 of 3 times when its file ran alone (76, 18, 18 ms). The time-out in the full run came from the host load (load average near 24). The limit stays.

Native checks on this machine:

- `test:native`: pass (g++ 14.2; clang 23.1.7 also passed as a control).
- `test:native:asan`: NOT AVAILABLE on this machine. The kernel has 39-bit virtual addresses (`CONFIG_ARM64_VA_BITS=39`); the ASan runtime of GCC (`0x500000000000`) and of clang 23.1.7 (`0x040000000000`) need addresses above that range. HWASan of clang 23.1.7 also stopped (`unable to mmap`). The LLVM release in the home folder was deleted (12 GB).
- Substitute that runs: UBSan alone with g++ (`-fsanitize=undefined -fno-sanitize-recover=undefined`, same sources as the script): all checks pass. Each later task that changes C++ records "ASan not available on this machine" and the UBSan result.

Machine facts for later tasks:

- `/tmp` is a full tmpfs (owned partly by another account). Each command runs with `TMPDIR=$HOME/.cache/devicescan-tmp`.
- `gentle-ai review mode` is on (global) on this machine. The owner owns the switch.
- The Android Emulator has an unknown TalkBack state: a hook on the MacBook refused the read-only `adb` queries.

## Next step

T18.2 map (parent, 2026-12-18, read-only Claude Explore agent, opus; line numbers of this file at that time). Simulator points: P1 toolbars without Rename, Sign, Text; "More" has only "Delete"; the closing line "This scan did not leave this phone." (868, 1207). P2 pager tree: no "Previous page" label on the iOS scroll area; no empty label on the Android "1 of 3" node (870). P3 export sheet: group names in the tree; iOS helper "From 0.1 to 100 MB." red in the error state (decide); Android selected chips look different; iOS empty space below Export (919, 940). P4 exported PDF A4 and Letter: white margins, not transparent (940). P5 export sheet with a large font: it scrolls, no cut text (995). P6 filter panel tree: slider role and increment/decrement actions; no slider node for Original; tag labels (777, 803, 816). P7 no empty page image for about 0.6 s after "Apply to all pages" (805, 816). P8 imported real page photos: Faded background white, Auto choice, Whiteboard limit 200 (816, 820). P9 saved page image with no thin lines at top and bottom (788). P10 Android crop handle drag from the screen edge starts the back gesture (1099, 1133). P11 "Remove shadows" on changes the Auto line from Greyscale to Colour (decide) (1099, 1131, 1133). P12 Android new photo page, then "Black and white": "Remove shadows" stays off (1316, 1319). P13 HEIC import on Android (Photos) and iOS (`simctl addmedia`): upright; above 64 MP refused (1299, 1319). P14 Android disabled Crop and Filter icons look different (1259, 1262). P15 old Android documents with empty-page thumbnails: find the cause (1259, 1262). P16 review screen tree: order of "Undo" and "Page deleted.", thumbnail move actions, strip reading order (510, 537). P17 Undo row against the design (511). P18 delete the last page, then the system back gesture: focus guard (510). P19 "Reduce motion": drag reorder with no animation (527, 537). P20 the camera strip does not scroll to the newest page (decide) (480). P21 Android emulator camera, large page: the guidance text does not cover the bottom edge (398). P22 Android emulator camera flows: auto-capture arms again after a page change and after a cancelled import; a batch mixes camera and import pages; the screen can close while a page is processed (340, 399, 475). P23 Android emulator camera, white page: contrast of the top camera buttons (1356, 1365). P24 iOS tree: the Scan button is reachable by its reference (433). P25 release build: no Expo development button (401, 512): moved to T18.3, because the owner's phones get a release build. Phone groups for T18.3: H1 times and memory (mid-range Android, iPhone), H2 Apple Vision on a physical iPhone, H3 real camera content (auto-capture limits, blur, glare, shadows), H4 real finger (crop snap, slider, hold-to-drag, crop drag lag), H5 capture controls (lens list, Light, torch, volume keys), H6 VoiceOver and TalkBack by ear for all core jobs, H7 other (a network file provider, a real picker error, HEIC from a real iPhone library). Status not decided: 276 (data extraction rules in the release APK), 347 (simulator camera permission before "no back camera"; simulator only), 510/626 (a small phone about 320 points wide), 585 (segments on real photos with text; passed at 613, not closed), 626 (a page with no original; T17 disables Crop), 431/476/479 (silent Vision failure, guard with no test, picker that never comes back), 1036 (Retake measures the new photo), 868 (toolbar over the closing line: P1).

T18.2 iOS result (MacBook Claude child, iPhone 18 Pro iOS 27, installed T16 build, Metro on the Pi; screenshots on the Mac in the child scratch folder; parent check of each failure against the code with a read-only Explore map, opus):

- PASS: P1 (the iOS layout of `DESIGN.md`: glass Share at the top right; the toolbar Crop, Filter, More; "More" has only "Delete"; the closing line is 45 pt above the toolbar at the end of the scroll; the brief had the Android layout), P2, P13 ("This photo is too large to open. Choose a smaller photo."), P18 (the swipe goes back to the camera; the batch stays), P19 only after an app restart.
- Confirmed defects (the code explains each one): P4 transparent PDF margins (`pdf.cpp:75-76` has no fill; same writer on both systems): fixed, see below. P5 "Share" and "Save to folder" labels cut at the largest text (HeroUI Button `md` has a fixed height of 48 pt, `button.css:51-52`). P6 the intensity thumb has no Adjustable trait (the HeroUI primitive sets `role="slider"`, which wins over `accessibilityRole="adjustable"` and gives no iOS trait). P19 `useReducedMotion` of Reanimated 4.7.1 reads the setting once at app start. P7 one empty frame (about 33 ms) after "Apply to all pages" (`usePageImage` gives `undefined` while the new page file loads; `ReviewPage` then shows an empty view). P3 the export chips have role `listitem` (no button trait); the group label is on a plain `View`. The horizontal pager and strips show a "Vertical scroll bar, N pages" node (no `showsVerticalScrollIndicator={false}`). The scan screen keeps "7 pages imported." after all pages are deleted in the review.
- Decisions for the owner: P3 the helper "From 0.1 to 100 MB." and the error "Type a number from 0.1 to 100." are both red (#ff383c on #f2f2f7, about 3.2:1, below WCAG 2.2 AA 4.5:1); P17 "Undo" has the colour and weight of the message text and does not look like a button; P20 the strip does not scroll to the newest page; the review "Move left" and "Move right" arrows at the top right look like page arrows (the child moved a page by mistake).
- Not proved, moved to the phones (T18.3): P8 (pink patches with "Faded text" and light text with Auto Greyscale on synthetic photos) and P9 (a 1-px grey edge row; the test photos have blurred edges) to H3; P16 "Undo" before "Page deleted." in the tool tree (the JSX has the text first; the tool can sort by frame) and P24 (the tool refuses `press @ref` on the Scan tab, a tap by position works) to H6 VoiceOver by ear; the Import sheet that did not open on one tap (2 times) to H4.
- OBSERVATION: P11 the Auto line did not change with "Remove shadows" on any of 3 pages (the Android result decides if a question is needed). The Filter icon `camera.filters` shows 2 grey circles and 1 black (system symbol, no app code). The unsaved batch stays after an app restart (spec: an interrupted batch keeps its pages).
- Android: the first child stopped at app start ("Cannot find native module 'ExpoSharing'"; the emulator had an APK of 2026-12-10, probably from an old snapshot). A new child rebuilds the debug build at `46e5594` and runs P1-P23.

T18.2 fix 1 (P4, inline): `placement()` in `pdf.cpp` fills the page white (`1 g`, `re`, `f`) before the image; the PDF test checks the full content stream of both pages; `ARCHITECTURE.md` updated. Codex child: RED with the `HEAD` `pdf.cpp` (2 checks fail: the two content streams), GREEN `test:native` 139, UBSan 139 (only the 3 known `%lld` warnings), `format:check` 304 files, `git diff --check`: pass. Commits `a00dce3` fix(image-pipeline), `f3b54e3` docs(architecture); pushed `46e5594..f3b54e3`. Review assessment (base `f34d385`): medium, `review_due` false, `under_budget` (46 lines).

T18.2 Android result (MacBook Claude child; new debug build at `46e5594`: `expo run:android` exit 0 in 305 s, the installed APK equals the built APK, its dex has `expo.modules.sharing`; Metro on the Pi):

- PASS: P1 ("More" has only "Delete"; Crop, Filter, Share; the closing line is clear at the end of the scroll), P2, P5 at the Settings maximum 2.0 (labels cut only at scale 3.2, which Settings does not offer), P9 on a new page, P12, P13, P19.
- Same as iOS: P4 (fixed in `a00dce3`), P7 (about 170 ms of empty page, blank thumbnails and empty icon buttons), P3 (no group nodes; the titles "Format", "Page size", "Size" are not headings), P11 (the Auto line does not change), P17 ("Undo" looks like text), P20 (page 7 cut at the right edge).
- New failures: P3 the selected chip (#d6e6d9, text #225b39) and the other chips (#d0e8d2, text #171d18) have 1.0:1 background contrast and no check mark. P10 a drag that starts on the outer part of a crop handle near the left edge starts the system back gesture and closes the editor (no gesture exclusion). P14 disabled toolbar icons #414942 against enabled #171d18 (no other cue). P16 the strip thumbnails 2 to N have width 0 and `visibleToUser=false` in the tree, and the tree order is 2, 3, 4, 1 (TalkBack can reach only page 1?). P17 the warning alert title #a77520 on #eff6ed is 3.66:1 (below 4.5:1). P18 one back gesture during the Undo time of the last page closes the review and the scan screen, and the app goes to the Library with no confirmation; the Undo is lost.
- OBSERVATION: P6 the hidden slider of "Original" stays in the tree with `visibleToUser=false`; two switch nodes ("Remove shadows" and a nested "off"); the panel label has "Preview: 302 ms". P8 Faded text gives a slight yellow tint; Auto gives Greyscale with light text on the faded page. P15 the 10 Dec 2026 documents 19:29 and 18:54 show empty thumbnails (page file 74,692 B, thumbnail 17,002 B; data of a pre-release build). The native document title does not scale with the font size.
- NOT RUN: P21, P23, the auto-capture re-arm of P22 (the emulator camera shows a checkerboard file, not the virtual scene): to the phones (H3, H5). P22 passes for the mixed batch, the cancelled import and the close during processing.
- Left on the emulator: the new build, a document "Scan 18 Dec 2026, 02:20", all originals deleted (P14), the test images in `/sdcard/Pictures/dstest/`. Metro stopped by the parent.

T18.2 fix 2 (route: delegated direct, Codex writers; writer reason: parallel units with disjoint surfaces, and the parent-context backstop; a second read-only Explore map, opus, gave the Android causes; parent spot check `batch-strip.tsx:255-261`; parent added the theme token `--page-action` #1d7a45 before the writers):

- W1 (export sheet, theme danger, filter slider, Android toolbar): `hideOnInvalid` on the help line; danger #D70015 light, #FF6961 dark (the HeroUI dark red #DB3B3E was 3.67-4.71:1, so the Q41 fallback applies) and a dark danger button text; chips `role="button"`, group titles `accessibilityRole="header"`, selected chips accent fill (background contrast 4.27-6.18:1 against the other chips); Share and Save to folder `h-auto min-h-12 py-2`; slider `role={undefined}` so `accessibilityRole="adjustable"` gives the iOS Adjustable trait and the Android SeekBar (React Native sources cited); Android toolbar icons without `tint`, disabled content at 38 % of the foreground. Calculated ratios (not device measures): field error 4.83-7.45:1, danger Alert title 6.56-7.60:1. Checks (writer): scratch contrast test RED 11 fail, GREEN 24 pass; focused `bun test` 56 pass; typecheck, lint, `format:check` (306 files), `git diff --check`: pass.
- W2 (review screen, strips, scan status): `GestureDetector` inside the moved `Animated.View`; new `shared/ui/use-reduce-motion.ts` (follows `reduceMotionChanged`; a shared value carries it into the worklet); the camera strip scrolls to the newest page when the count grows; `useLastPageImage` keeps the last image for the same page id (`ReviewPage` has `key={page.id}`), and the strip stays mounted in a React `Activity` (hidden while the filter panel is open); "Undo" `font-semibold text-page-action`; "Move left" and "Move right" after Delete in the action row; `showsVerticalScrollIndicator={false}` on the horizontal pager, strips and camera control row; the import summary clears when a batch goes from 1 or more pages to 0. Checks (writer): hook RED 2 fail, GREEN 3 pass; focused `bun test` 152 pass; typecheck and lint pass after one fix each; `format:check`, `git diff --check`: pass. Parent review: accepted; the device check must prove that the hidden `Activity` hides the strip from sight and from the screen readers while the panel is open.
- W3 (Q42): `PHOTO_MARGIN` 56 in `crop-screen.tsx` (photo, handles, overlay and magnifier use the same rectangle); no automatic `router.back()` after the last delete (the blur commit stays); warning light #D48000 (iOS) and #C87000 (Android), dark #F7B750; calculated title and icon colour #8A5300 / #8A5308, 5.74-11.73:1. Checks (writer): contrast RED 2 fail, GREEN 8 pass; focused `bun test` 226 pass; typecheck, lint, `format:check`, `git diff --check`: pass. No component RED for the margin and the return (no test renderer).
- Parent docs: `ARCHITECTURE.md` (export sheet, slider, last image and `Activity`, strip detector and reduce motion, move buttons, no automatic return, crop margin 56, Android toolbar, text colours) and `DESIGN.md` ("Page action", "Status colours").
- Seam check and commits (Codex child): `bun run test` 904 + 23 + 41 on the first run, typecheck, lint, `format:check` (306 files), `git diff --check`: pass. Commits `a641b53` fix(mobile) theme colours, `89de106` fix(export), `af8935b` fix(capture) slider, `21947e1` fix(library) toolbar, `75fb5aa` fix(capture) strips, `b175995` fix(capture) review, `503125a` fix(capture) crop margin, `3daf1bf` docs(architecture), `a8ca23b` docs(design), `a97bae0` docs(odd); pushed `f3b54e3..a97bae0`. Review assessment (base `f34d385`): medium, `review_due` false, `under_budget` (459 lines, 20 paths).

T18.2 iOS recheck (MacBook Claude child; new debug build at `a97bae0`, `expo run:ios` exit 0 in 959 s; Metro on the Pi):

- PASS: R1 chips are buttons with `selected`; selected #1D7A45 with white text, others #E5E5EA with black text (the header trait is not visible to the tool). R2 only the error line, #D70015; the help line comes back in grey at a valid value. R3 at the largest accessibility size "Share" is 102 pt and "Save to folder" 188 pt high, two lines, nothing cut. R4 A4 and Letter: each content stream starts with `1 g` `re` `f`; on a transparent canvas every margin pixel is alpha 255, RGB 255 (P4 proved on iOS). R7 no scroll-bar nodes in the pager, the review strip and the camera strip. R8 "Undo" #1D7A45 semibold. R9 Move buttons after Delete with text; the header has only Back and the title; "Move left" disabled on page 1; "Move right" moves. R11 the camera strip scrolls to page 10. R12 after the last delete the review stays with "There are no pages to review."; Back goes one level. R13 the failure message of a refused HEIC stays (the clear after the last delete passed, but weak: the summary had already gone). R14 warning title #8A5300 on #FFFFFF, about 6.3:1. R15 photo margin 56 pt; a corner drag works.
- R5 not proved: the intensity thumb shows as type "Other" in the tool (XCTest fallback, "AX snapshot unavailable"). Parent check of the code: HeroUI `SliderThumb` passes `role={undefined}` in `restProps`, the primitive spreads props after `role="slider"` (`primitives/slider/slider.tsx:413-426`), and `View.js` does not touch `role`; thus the code should give the Adjustable trait, but the tool cannot show it. To the phones: H6 VoiceOver on "Intensity" ("adjustable"; swipe up and down change the value).
- R6 the page area was never empty (0 frames); while the panel is open the strip is not shown and not in the tree; a drag reorders after the panel closes. Residual: in 1 frame (about 9 ms) after the panel closes, the strip thumbnails are white. Accepted as a residual for M1 (one frame at 120 Hz), noted for the gate report.
- R10 NOT RUN: the tool cannot change Reduce Motion on iOS. To the phones (H6: change Reduce Motion while the app runs, then drag).
- OBSERVATION: other scroll views (document screen, export sheet, filter panel, the camera control row) still have system scroll-bar nodes (vertical scroll views; no change). "Back to camera" is an icon button with a label and no visible text.
- Left on the simulator: the new build, an empty batch, 13 test photos in Photos.

T18.2 Android recheck (MacBook Claude child; new debug build at `a97bae0`, `expo run:android` exit 0, Gradle 10 m 56 s; `libDeviceScanImagePipeline.so` has the white-fill strings; Metro on the Pi):

- PASS: R1 headings for "Format", "Page size", "Size"; chips are buttons with `selected`; selected #256A41 with white text, others #D0E8D2, fill contrast 5.02:1. R2 only the error line, #D70015; the help line comes back at a valid value. R3 at font scale 2.0 and 3.2 no label is cut. R4 A4 and Letter: each content stream starts with `1 g` `re` `f`; on a transparent canvas the margins are opaque white (P4 proved on both systems). R5 SeekBar "Intensity, 100 %" (the actions cannot be shown on Android by the tool). R8 "Undo" #1D7A45, 5.34:1, bold. R9 Move buttons after Delete; header only Back and the title. R10 "Remove animations" off and on with no restart: no animation, then animation. R11 the newest page is fully visible after 8 and 9 pages. R12 after the last delete the review stays; one back gesture during the Undo time goes to the camera and the scan screen stays open (P18 proved). R13 the summary does not show after the last delete; the refused 67 MP HEIC message stays after 20 s. R14 warning title #8A5308 on #EFF6ED, 5.74:1. R16 disabled toolbar icons #979F96 against enabled #171D18 (P14 proved).
- R7 PASS for P16: every visible thumbnail has width > 0, `visibleToUser=true` and left-to-right order. New defect: after "Move right" or a drag, the tree order no longer follows the screen ("Page 2 of 9" at x=240 comes before "Page 1 of 9" at x=48), thus the TalkBack order can be wrong after a move. The code renders the tiles in page order with `key={page.id}` (`batch-strip.tsx:338-344`), so the cause is not clear (the animated `zIndex`? the native reorder?).
- R15 FAIL in part: the margin is 56 dp; a drag from 33 dp and 40 dp moves the handle; a drag from 29 dp starts the system back gesture and closes the editor. The back-gesture zone of this emulator is wider than 29 dp, thus the 56-pt margin (touch zone from 24 dp) does not clear it.
- R6 FAIL in part: the page area is never empty; the strip is hidden and not in the tree while the panel is open; a drag works after. After the panel closes, the 7 action icons are missing for 13 frames (about 433 ms), and 5 of 6 thumbnails are white for 3 frames (about 100 ms), then fade in for 7 frames (probably the Android Image fade and the native views made again: Fabric does not mount a `display: none` view).
- OBSERVATION: each font-size change sends the app back to the Library (the Android activity starts again; the batch stays as a draft). A cancelled Android share sheet still adds "Shared through the share sheet" to the timeline (the system gives no result).
- Left on the emulator: the new build, a document "Scan 18 Dec 2026, 13:57" with its original, share steps on "Scan 18 Dec 2026, 02:20", one PDF in `cache/export`. Metro stopped by the parent (36 samples, 0 restarts, port 8081 free).

T18.2 fix 3 (Q43 item 3, Codex writer W4, delegated: context backstop; `react-native-best-practices` skill):

- Cause (supported, not proved on the device): every tile had layout `left: 0` and only a transform; Android `ViewGroup` sorts accessibility children by layout position and falls back to a stable id on a tie (`ViewGroup.java` 8629-8724; `ReactViewGroup.kt:1044-1050` keeps the Android order). The React Native explicit order prop is behind a feature flag that is off by default (`ReactNativeFeatureFlagsDefaults.h:72`); not used.
- Fix: new pure `tilePosition(index, step, x)` in `capture/domain/page-order.ts` (layout `left = index * step`, `translateX = x - left`); `batch-strip.tsx` sets both in one animated style, so at rest the layout matches the screen and a new list index does not move the tile. Drag, lift, drop, reduce motion, actions and the camera strip unchanged. `ARCHITECTURE.md` "Drag" bullet updated.
- Checks: RED 2 fail, GREEN 13 pass (`page-order.test.ts`); `bun run test` 906 + 23 + 41; typecheck, lint, `format:check` (306 files), `git diff --check`: pass. No component test renderer: the device check proves the order.
- Risk: none of items 1-5; the component part has no test (the device check is the proof).
- Commits `b4927da` fix(capture) strip reading order, `b3af016` docs(architecture), `e1a1922` docs(odd); pushed `a97bae0..e1a1922`. Review assessment (base `f34d385`): medium, `review_due` false, `under_budget` (520 lines, 22 paths).
- Device check (MacBook Claude child; JavaScript from Metro on the Pi, the bundle has `tilePosition`; installed builds of `a97bae0`): Android A1 9 nodes in tree order 1 to 9, visible ones width > 0; A2 after "Move right" the tree order follows x and the bounds match the tiles; A3 drag from slot 2 to slot 4: no jump at the release or when the new order comes back, tree order follows the screen; A4 "Move left" on page 9 after a scroll to the end: correct order and bounds, also for tiles that were off screen; A5 animations off with no restart: tiles move in 1 frame, no jump, order correct: all PASS. iOS I1 drag 2 places and "Move right": no jump, screen order correct; I2 tree order follows x, frames match: PASS. A6 TalkBack by ear NOT RUN (the tools cannot turn TalkBack on): to the phones, H6. Off-screen Android nodes have width 0 (Android reports nodes that are not visible this way). One of 9 imported files was refused: the 67 MP HEIC test photo (expected).
- Metro stopped by the parent.

T18.2 is done (2026-12-18). Proved on the simulator and the emulator: P1, P2, P3, P4 (white PDF margins, both systems), P5, P7 (page area never empty), P9 on a new page (Android), P12, P13, P14, P16 (TalkBack reach and the strip order at rest), P17, P18, P19 (Android; iOS needs a restart for the tool), P20, Q41 and Q42 changes, Q43 item 3. Moved to T18.3 (phones): H3 P8, P9, P21, P22 re-arm, P23; H4 the Import sheet that did not open on one tap; H6 by ear: R5 the intensity slider is "adjustable" with VoiceOver (the tool shows "Other"), R10 Reduce Motion changed while the app runs (iOS), A6 the TalkBack order of the strip after a move, P16 the iOS order of "Undo", P24, the two Android switch nodes, the P11 watch; P25 no development button in the release. For the gate report (T18.4): R15 limit (Q43 item 1: a touch 27 dp or more off the handle circle, toward the edge, starts the Android back gesture); R6 residual (Q43 item 2: Android action icons missing about 0.4 s and thumbnails white about 0.1 s after "Apply to all pages"; iOS thumbnails white for 1 frame); an Android font-size change sends the app to the Library (the batch stays); a cancelled Android share sheet still adds "Shared through the share sheet"; system scroll-bar nodes in other vertical scroll views (document screen, export sheet, filter panel, camera control row); P15 old pre-release data.

Next: T18.3, the phone check. A MacBook child builds a release build and installs it by USB on the owner's phones (the iPhone needs the owner's Apple ID signing in Xcode once); the owner runs a short checklist (H1-H7, P25). Then T18.4, the gate report on the Pi.

T18 progress (2026-12-18): T18.1 is done (T18.1a measures, T18.1b code, Q40 size fix, review of `adb9911..f34d385` approved and acknowledged, T18.1c proof: reproducible arm64 build, CAMERA-only release, each one-ABI APK 34.2-37.0 MB, iOS archive). Next: T18.2, the simulator points (first a read-only map of the open T18 points from T9 to T17 in this document that a simulator or emulator can check). Earlier plan text: the review of the branch (sync, then the preflight), the Q40 commit, then T18.1c (two clean release builds, `check:apk` with the permission check, `compare:apk`, the version code and size of each ABI).

T17 is done (2026-12-17). Next: T18, the M1 gate (accuracy figure, times on physical phones, `check:apk` on the release package, the flow with a screen reader; and the T18 points from T9 to T17). Most T18 points need a physical phone and the owner.

T18 plan (parent, 2026-12-17, from a read-only inventory, one Claude Explore agent; rules Q39):

- Inventory facts: the spec has no M1 exit list (search "exit": 0 hits); gate rules in the spec performance table and quality rules (blocks .18954, .19017, .19138, .19512, .19720, .19803; reference devices .18709). Evidence now: capture to page and filters on the simulator and emulator only; the release manifest at T7c (line ~330) has INTERNET, SYSTEM_ALERT_WINDOW, VIBRATE, USE_BIOMETRIC, USE_FINGERPRINT (the app source uses no haptics and no biometrics, so libraries add them; INTERNET is needed by the debug build for Metro, so it can go only from the release); the 4-ABI APK is 203.6-204.3 MB; `check:apk` last ran at T7c (not after expo-sharing, capture-buttons, document-import) and does not check permissions; `compare:apk` did not run in M1 (the M0 proof: two clean 4-ABI macOS builds byte-equal, and an arm64 Linux pair; macOS and Linux builds differ); accuracy: Android 43.6 % (mean IoU on 100 FairScan photos, in-sample), iOS 82.7 % (macOS Vision); no physical phone is named in the file. About 25 simulator points and about 30 physical-phone points are open (the inventory lists them with lines; closed points: Paperless strip, Vision limit, repeated auto page, faint Import, document delete, pager, slider drag, export sheet, Android sheet layout, shadow switch stops, countdown contrast and tap, TalkBack step value, PNG memory, HEIC from Files, temporary files, emulator camera image, timer and volume keys on the emulator).
- T18.1a, measure (MacBook, no code change): the source of each release permission (`manifest-merger-release-report.txt`), the APK size of each ABI (`reactNativeArchitectures`), the iOS purpose strings, `accuracy:vision`, the development button in the release bundle. Pi at the same time: `bun run accuracy`, `test:native` with UBSan.
- T18.1b, fix (Pi writer): a release-only removal of the non-camera permissions, one APK for each ABI, a permission allow-list in `check:apk` (with tests), Rename, Sign and Text hidden (Q39 decision 2).
- T18.1c, prove (MacBook): two clean release builds, `check:apk`, `compare:apk`, the permissions and the size of each ABI.
- Then T18.2 (simulator points), T18.3 (phones, owner checklist), T18.4 (gate report).

T18.1a Pi evidence (Codex child, low, at `adb9911`, 2026-12-17): `bun run accuracy` exit 0, all 100 photos 43.6 % (57 below IoU 0.9; no outline 54, wrong outline 3; app figure 64.3 %; plain 50.9 %, shadow 19.7 %, book 18.4 %, receipt 19.5 %, low-light 98.3 %, other 0.0 %; median 23.2 ms, maximum 26.5 ms on the Pi). This is the same figure as the M1 baseline (Q39 decision 3). `bun run test:native`: 139 passed, 0 failed. UBSan: 139 passed, 0 failed, no UBSan error, only the three known `%lld` warnings; the test executable was deleted.

T18.1a MacBook evidence (Claude child, opus high, temporary clone at `adb9911`, deleted after; 2026-12-17):

- Android release, 4 ABIs (`expo prebuild --clean`, `assembleRelease --no-build-cache`): exit 0, 1319 s, APK 206,176,112 bytes. `check:apk`: exit 0, 1385 entries, 11210 classes, 0 findings.
- Release permissions (`aapt2 dump permissions`) and sources (merger report): CAMERA (`android.permissions`); INTERNET (Expo template main manifest, and `expo-file-system`; debug needs it for Metro); SYSTEM_ALERT_WINDOW and VIBRATE (Expo template main manifest, `withAndroidBaseMods.js:59-60`; the debug and debugOptimized manifests declare SYSTEM_ALERT_WINDOW again); USE_BIOMETRIC and USE_FINGERPRINT (`androidx.biometric:biometric:1.1.0` through `expo-secure-store`; the app never sets `requireAuthentication`); `<package>.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` (androidx.core, a signature permission of the app itself, keep). ACCESS_NETWORK_STATE, READ/WRITE_EXTERNAL_STORAGE and RECORD_AUDIO are not in the APK; the release manifest of `with-no-camera-extras.js` removes ACCESS_NETWORK_STATE with `tools:node="remove"` ("REJECTED from [androidx.media3:media3-common:1.9.0]").
- One ABI for each build (`-PreactNativeArchitectures=<abi>`): arm64-v8a 70,603,675 bytes, armeabi-v7a 55,562,199, x86_64 72,588,807; each APK has only its own `lib/<abi>`. **All are above the 40 MB rule** ("Install size without optional models: 40 MB or less per architecture", spec row .19138). arm64 parts: native libraries 49,649,160 (36 files, stored with no compression), dex 11,783,312 (no compression), JS bundle 5,641,636, resources 2,907,231. Largest arm64 libraries: libQuickCrypto 9,445,240, libreactnative 7,048,592, libVisionCamera 6,023,224, libcrypto 4,978,952, libhermesvm 2,705,536, libappmodules 1,867,408, libexpo-sqlite 1,793,704, libreanimated 1,666,928, libexpo-modules-core 1,589,544, libNitroImage 1,450,800. R8 minify is on.
- Release bundle (Hermes bytecode): no button and no link opens a `dev/*` route; the three `app/dev/*` route files and their screen code are in the bundle, and each route redirects to `/` when `__DEV__` is false; the `if (__DEV__)` code is not in the bundle.
- iOS `Info.plist` after prebuild: `NSCameraUsageDescription` = the app text; `NSFaceIDUsageDescription` = the default text of the `expo-secure-store` plugin (`faceIDPermission: false` removes it); `NSLocalNetworkUsageDescription` and `NSBonjourServices` from `expo-dev-launcher` (the `Info.plist` is shared, so a release has them too). No missing purpose string on the paths that the app uses (VisionCamera asks for the microphone only through `requestMicrophonePermission()`, which the app does not call; the photo picker needs no text).
- `bun run accuracy:vision`: exit 0, all 100 photos 82.7 % (26 below IoU 0.9; no outline 12, wrong outline 14; app figure 87.1 %; plain 84.7 %, shadow 72.2 %, book 67.6 %, receipt 97.2 %, low-light 98.4 %, other 97.2 %; median 10.7 ms, maximum 226.9 ms). Same as the M1 baseline.

T18.1b code (route: delegated direct, one Codex writer, high; trigger: 2 or more non-trivial files; 2026-12-18):

- Release permissions: `plugins/with-no-camera-extras.js:28-36` release manifest also removes INTERNET, SYSTEM_ALERT_WINDOW, VIBRATE, USE_BIOMETRIC and USE_FINGERPRINT (`tools:node="remove"`; debug unchanged). Evidence: the only SecureStore calls (`security/infrastructure/secure-key-store.ts:12-14`) set no `requireAuthentication`; `expo-secure-store` Android code gives the cipher with no biometric prompt when that flag is false (`SecureStoreOptions.kt:13`, `AuthenticationHelper.kt:22-27`); no `fetch`, download or `expo-updates` in the app. RED (the manifest lacked INTERNET) then GREEN, plugin test.
- `check:apk`: `scripts/check-apk-permissions.ts` (pure parse of `aapt2 dump permissions`; allow-list CAMERA and `<package>.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`; an unknown line throws); `scripts/check-apk.ts:13-50` finds `aapt2` in the newest SDK Build Tools; a finding gives exit 1, no `aapt2` gives exit 2. RED 3 failed, GREEN 4 passed (fixture). Not run on a real APK yet (the Pi has no Android SDK): T18.1c.
- iOS: `app.config.ts:51` `["expo-secure-store", { faceIDPermission: false }]` (option confirmed at `expo-secure-store/plugin/src/withSecureStore.ts:21,34-45`); RED/GREEN on the generated property list.
- One APK for each ABI: `plugins/with-reproducible-android.js:18-51` adds a release `androidComponents.onVariants` block: versionCode = base × 10 + n for exactly one ABI (armeabi-v7a 1, x86 2, arm64-v8a 3, x86_64 4), base × 10 for more ABIs; base is the Expo versionCode (now 1, thus 10 and 11-14). RED 3 failed, GREEN 3 passed. `fdroid/README.md:36-47` gives the procedure. Not built yet: T18.1c.
- Toolbars (Q39 decision 2): Rename, Sign and Text are removed from `library/ui/document-toolbar.tsx` and `document-toolbar.android.tsx`; the "More" menu keeps "Delete". No toolbar render test exists (no RN renderer).
- Root `bun run test` now also runs `./apps/mobile/plugins`. Parent review: docs updated inline (`ARCHITECTURE.md` toolbar and Android manifest bullets, `README.md` `check:apk` text).
- Writer checks (2026-12-18): `bun run test` 901 + 23 + 41 passed, 0 failed (the photo import test passed in 20 ms; a focused repeat passed); typecheck, lint, format:check (304 files), `git diff --check` exit 0; `expo export` Android (6.8 MB) and iOS (6.6 MB) exit 0.
- Review (2026-12-18): `gentle-ai review assess --base-ref 90aa45d --committed-only` after the push gave risk high, `review_due` true (`high_risk`), 14,358 changed lines. The preflight STATUS stopped with `managed_assets_outdated` (continuation `gentle-ai sync --agent claude-code`; the dry run lists the components engram, skills, context7, permissions, gga, claude-theme, opencode-gentle-logo, persona, but no files). Q40a (owner, 2026-12-18): "Run the sync (Recommended)": one sync run, then STATUS again. Sync (Codex child): exit 0, 93 files changed (Claude Code instructions, output style, skills, commands, `~/.claude/settings.json`, `~/.claude.json`, `~/.codex/AGENTS.md`); in `settings.json` the `permissions.deny` credential entries changed from relative paths (`Read(.aws/credentials)`) to home paths (`Read(~/.aws/credentials)`), and the PreToolUse hook `gentle-ai sdd-preflight-hook --agent claude-code` was removed; 8 review agents in `~/.claude/agents` were kept unchanged (ownership not verified, no action needed). STATUS then gave `fresh_target_ready`, and START (lineage `review-3e0d7fa9ca501c18`) failed in preflight with `lens_context_budget_exceeded` (202 paths; no review authority was made; split into smaller candidates). Parent decision: the review candidate is the work unit, not the branch: base `adb9911` (T18.1b and Q40 commits). Review of `adb9911..f34d385` (15 files, 362 lines, tier high, risk evidence "code that starts other processes in scripts/check-apk.ts"): owner consent "Review this change" (granted); lineage `review-b63e169db37ee285`; four lenses (risk, resilience, readability, reliability) captured in process, all exit 0; state approved; acknowledged (`gentle-ai.review-acknowledged/v1`, authority burned). The reviewed boundary is now `f34d385`. The commits from `90aa45d` to `adb9911` (about 14,000 lines) have no review: the gate report lists this. Advisory findings (non-blocking, later work): R1-001 (`aapt2` path from the environment, trusted developer machine), R2-config-comment-mismatch (`app.config.ts:39-40`: the comment above `blockedPermissions` does not say that this list applies to every build, so INTERNET must not go there), R2-versioncode-magic (the versionCode rule is explained only in `fdroid/README.md`, not near the code), R2-check-apk-order (a missing `aapt2` exits 2 before the class findings show), R3-001 (no test of the `aapt2` wiring; the strict parser throws on an unknown `aapt2` line, so a real dump with another line kind gives exit 2: T18.1c runs it on a real APK).
- Size options (MacBook child, opus high, clone at `adb9911`, deleted after; 2026-12-18), arm64 release: A now 70,603,675 bytes (build); B with `-Pexpo.useLegacyPackaging=true` (native libraries compressed, `extractNativeLibs=true`) 37,016,095 bytes (build), phone storage about 86,665,255 (estimate: APK plus the extracted libraries, no ART files); B plus compressed dex about 30,682,966 (estimate, `gzip -9`); without `libQuickCrypto.so` 61,158,435 (calculation). `libcrypto.so` (OpenSSL 3.3.2, 4,978,952 bytes) is needed by `libexpo-sqlite.so` for SQLCipher, not by QuickCrypto (QuickCrypto links OpenSSL statically). Dex (R8 mapping): `androidx.compose` 2.09 MB (from `@expo/ui`), `expo.modules` 1.18 MB, `com.facebook` 1.10 MB, `androidx.camera` 0.87 MB; no ML Kit, no `com.google.android.gms`. iOS Release `.app` for a device, unsigned, not an archive: 82,668 KB (`du`), zip 26,355,127 bytes; the main binary keeps its symbols (43.9 MB; 21.7 MB stripped); `Assets.car` has 1024-px Expo icon images (0.7-1.25 MB each).
- Q40 code (route: direct inline, parent; one mechanical config line, option confirmed at `expo-build-properties/build/android.js:152-153` and `pluginConfig.d.ts:170`): `app.config.ts` `["expo-build-properties", { android: { minSdkVersion: 29, useLegacyPackaging: true } }]` (sets `expo.useLegacyPackaging=true`); `fdroid/README.md` "One release APK for each ABI" has the size note. Not built yet: T18.1c.
- Q40 commit: 2fae77d feat(android): compress the native libraries in the APK
- Closed by Q40 (was open): the size rule. All one-ABI APKs are above 40 MB (arm64 70.6 MB). A MacBook child measures the size options (compressed native libraries, dex, QuickCrypto share, iOS app size); then the owner decides (Q40).
- Commits: 24f5536 feat(mobile): remove unused permissions from the release; 9839e27 feat(scripts): check the permissions in the APK; 4ecd3f6 feat(android): give each ABI APK its own version code; 80f95e8 feat(library): hide Rename, Sign and Text; 72570bb docs(release): describe the permission check and the ABI codes

T18.1c proof (MacBook child, opus high, two temporary clones at `f34d385`, deleted after; 2026-12-18):

- Clean build A and clean build B (a different folder; no `android`, no native `build` or `.cxx` folders, `--no-build-cache --no-configuration-cache`), `arm64-v8a`: exit 0 (6 min 54 s, 6 min 41 s). The two APKs are byte-identical (SHA-256 `fc3d5b5f331d1722e810e7e744d51914c13fb222e8d0e41b915547278711469d`, `cmp` no difference); `compare:apk` exit 0, 1,275 entries the same. Note: build B ran two times (a T3 server restart stopped the first run); the first run left `node_modules/@react-native/gradle-plugin/*/build`, which the README clean-state `find` does not delete, so 18 Gradle plugin tasks were up-to-date in build B (all app and native tasks ran again). Fix: `fdroid/README.md` clean state also deletes these folders.
- `check:apk` A and B: exit 0, 1,275 entries, 11,210 classes, 0 findings; the permission check ran (`aapt2` 37.0.0; without `ANDROID_HOME` the same command gives "Cannot find aapt2", exit 2). Real `aapt2 dump permissions`: `uses-permission` CAMERA, `permission` and `uses-permission` `<package>.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, nothing else (the strict parser read the real output: R3-001 risk not seen). `dump badging`: `versionCode` 13, `versionName` 0.1.0, target SDK 36, compile SDK 37, `native-code: 'arm64-v8a'`; `extractNativeLibs=true`; 36 `.so` `Defl:N`, 16,325,559 bytes compressed, 49,649,160 uncompressed.
- Size: arm64-v8a 37,013,670 bytes (37.01 MB); armeabi-v7a 34,189,690 (34.19 MB, `versionCode` 11); x86 36,880,954 (36.88 MB, 12); x86_64 36,962,198 (36.96 MB, 14); all four ABIs 82,997,839 (83.00 MB, 10). Each one-ABI APK has only its own `lib/<abi>`; `check:apk` exit 0, 0 findings on each. **The size rule passes for each architecture (download size).**
- Debug: `:app:processDebugMainManifest` exit 0; the merged debug manifest keeps INTERNET and ACCESS_NETWORK_STATE (also ACCESS_LOCAL_NETWORK, CHANGE_WIFI_MULTICAST_STATE, SYSTEM_ALERT_WINDOW, USE_BIOMETRIC, USE_FINGERPRINT, VIBRATE from the development launcher and libraries).
- iOS archive (`xcodebuild archive`, Release, `CODE_SIGNING_ALLOWED=NO`): exit 0 (about 4 min 19 s). The `.app` `Info.plist` has only `NSCameraUsageDescription` (no Face ID text; the source `Info.plist` also has the development launcher `NSLocalNetworkUsageDescription`, but the Release `.app` does not). `.app` 60,384 KB (`du`), zipped 23,284,425 bytes, main binary 21,066,464 bytes with no local symbols (dSYMs in the archive). The App Store size is not measured (no signing).
- Notes for the gate report: the `check:apk` summary does not print a permission line (the check is silent; exit 0 against exit 2 shows that it ran); the release manifest has `android:permission="android.permission.DUMP"` on the `androidx.profileinstaller` receiver (it protects the receiver; the app does not request it).
- Follow-up (parent, inline, comments and docs only, 2026-12-18): `app.config.ts` comment above `blockedPermissions` (R2-config-comment-mismatch), the versionCode rule comment in `with-reproducible-android.js` (R2-versioncode-magic), the `fdroid/README.md` clean state and the 2026-12-18 proof. Not changed: R1-001 (trusted environment), R2-check-apk-order (documented), the silent permission line.
- Follow-up commits: 859535b docs(mobile): explain the release permissions and version codes; 69f5c14 docs(fdroid): record the M1 reproducible build proof

Earlier: T16 is done (2026-12-17). Then: T17 (settings: the space that originals use and a delete action, F35; confirm before unsaved pages are discarded). Note for the T17 map: the T16 device check showed that a confirmation already exists when the batch closes ("15 pages are not saved." → Discard → "Discard 15 pages? The app deletes these pages from the phone. You cannot get them back." → "Discard pages"); the map must find which discard paths still have no confirmation.

T17 plan (parent, 2026-12-17, from a read-only map, one Claude Explore agent; rules Q38):

- Map facts: `originalFile` can be `null` already (`library/domain/page.ts:32-33`, column `original_file` NULL allowed); the edits already refuse a page with no original (`render-page.ts:69-75`) and the review disables Rotate, Crop and Filter with "Not available. The original photo of this page is deleted." (`review-screen.tsx:547-581`); the document screen checks `canCrop` (selected page) and `canFilter` (all pages) (`page-selection.ts:13-14`); export reads only `imageFile`. All page files are in `Documents/pages` (`page-<id>`, `page-<id>.thumbnail`, `original-<id>`); no file-size API is used yet (expo-file-system 58 has `File.size`). The settings screen shows only "No settings yet." (`app/(tabs)/settings/index.tsx:3-5`). No document delete exists: the "More" menu items "Rename" and "Delete" have no handler (`document-toolbar.tsx:35-40`, `document-toolbar.android.tsx:26-29`); each `DELETE FROM documents` now needs `is_draft = 1`; the cascade removes pages and events, and the trigger permits it (`sqlite-library.test.ts:417`). Discard paths: only the library "Discard" removes the batch, and it asks; the review Delete has Undo, also for the last page (`review-screen.tsx:356-379`).
- T17.1, app (application, infrastructure, composition root; test first): a size read in the page-file port; `originalsSpace` (sum of the original files of saved pages); `deleteOriginals` (one transaction sets `original_file` NULL for all pages of saved documents and gives the names, then the files are removed; in the batch queue); `deleteDocument` (one transaction reads the file names and deletes the saved document with its pages and events, then the files are removed); the document-screen hint for pages with no original if it is missing.
- T17.2, UI (HeroUI only): the "Storage" section with the dialog and the result texts; "Delete" in the document "More" menu (iOS and Android) with its dialog, then the library with "Document deleted.". JS only: Metro and the installed T16 build are enough for the device check.

T17.1 code (original photos space and delete, document delete; route: delegated direct, one Codex writer, 22 changed and 3 new files; parent review of the delete order and the SQL):

- New: `library/application/storage.ts` (`originalsSpace`, `deleteOriginals` → `{ bytes }` of the removed files, `deleteDocument`), `shared/application/remove-each.ts` (continues after a synchronous or an async failure), `PageFileSizes.size` (`page-files.ts:70`, `File.size` in `page-files-folder.ts:24`; a missing file gives 0). SQL (`sqlite-library.ts:424-455`): `SELECT DISTINCT original_file … WHERE original_file IS NOT NULL AND document_id IN (SELECT id FROM documents WHERE is_draft = 0)`; the same condition in one `UPDATE pages SET original_file = NULL` transaction; the document delete checks `is_draft = 0`, reads the page names and runs `DELETE FROM documents WHERE id = ? AND is_draft = 0` in one transaction (the cascade removes pages and events; test `sqlite-library.test.ts:944`). Composition root: the three functions in the batch queue (`composition-root.ts:225-246`); the document files are removed with their thumbnail cache entries.
- Hint "Not available. The original photo of this page is deleted." added to `page-selection.ts:4`, `document-screen.tsx:197` and both toolbars (the review already had it).
- Writer evidence: RED (missing size and SQL methods, wrong byte totals, no transaction failure, no document clean-up, no hints, no exports; a synchronous removal error also stopped the clean-up before its fix); GREEN 150 focused tests; `bun run test` 894 + 14 + 41, typecheck, lint, format, `git diff --check`, both `expo export`: pass.
- Parent review: accepted. The rows change before the files; a failed transaction removes no file; the batch queue keeps a Save out of the delete.
- T17.1 commits: `0ee5adb` feat(library), `5cf9401` docs(architecture), `32e68cd` docs(odd); pushed `bd45770..32e68cd`. Checks: `bun run test` 894 + 14 + 41, typecheck, lint, format, `git diff --check`: pass. Review assessment: medium, `review_due` false, `under_budget` (13,642 lines).

T17.2 code (Storage section and document delete screens; route: delegated direct, one Codex writer, 8 changed and 5 new files; parent review of the texts and the flow):

- New: `library/ui/storage-screen.tsx` (thin Settings route), `library/ui/delete-dialog.tsx` (HeroUI Dialog for both deletes; controls disabled and a press guard during the delete), `library/application/storage-text.ts` (all texts), `shared/application/size-text.ts` (moved `sizeText`; export texts unchanged). Changed: both document toolbars ("Delete" in "More"), `document-screen.tsx:193-220` (`router.dismissTo` the library with `deleted=<id>`; on failure the dialog stays), the library route (the id is the key of `LibraryScreen`) and `library-screen.tsx:98,162-164` ("Document deleted." until blur).
- Texts: all Q38 texts, exact. Parent-added state texts (in the brief): "Reading the space of original photos." (loading label), "The app could not read the space of original photos." with "Try again", "The document was not deleted. Try again.". Writer-added loading labels: "Deleting original photos.", "Deleting document.".
- Writer evidence: RED (empty and loading states, failure text, singular document text), GREEN 16 focused tests (7 new); `bun run test` 901 + 14 + 41, typecheck, lint, format (300 files), `git diff --check`, both `expo export`: pass.
- Parent review: accepted. The list already loads again at each focus; the key only makes the result show again, and as a side effect the search text and the type filter start again after a delete (accepted, recorded in `ARCHITECTURE.md`).
- T17.2 commits: `59ee010` feat(library), `0db0a91` docs(architecture), `90123f9` docs(odd); pushed `32e68cd..90123f9`. Checks: `bun run test` 901 + 14 + 41, typecheck, lint, format, `git diff --check`: pass. Review assessment: medium, `review_due` false, `under_budget` (13,995 lines).

T17 device check (MacBook, one Claude child; no build: the T16 build stays installed, Metro on the Pi at `90123f9`):

- iOS (iPhone 18 Pro; a 2-page test document) and Android (Pixel 10 Pro; a 1-page test document): "Storage", "Original photos", "<size>. The app uses them to change the crop and the filter of saved pages." and "Delete original photos" show; the size goes up after a save (iOS 25.5 → 25.7 MB, Android 5.7 → 5.9 MB). The delete dialog has the exact Q38 texts; "Keep original photos" changes nothing; "Delete original photos" gives "Original photos deleted. 25.7 MB is free now." (Android 5.9 MB), then "No original photos." with no button.
- After the delete: the page images show; Crop and Filter are disabled (iOS grey). Android snapshot: `"Crop. Not available. The original photo of this page is deleted." [disabled]`, the same for Filter; a tap on Crop does nothing. iOS: the tool gives no accessibility hint, so the hint is not read on iOS (the code sets it: `document-toolbar.tsx:32`).
- A new batch keeps its originals: Rotate, Crop and Filter are enabled in the review, and Settings stays "No original photos."; the library "Discard" texts are as before ("1 page is not saved.", "Discard 1 page?", "The app deletes this page from the phone. You cannot get it back.", "Keep page", "Discard page").
- Document delete: the "More" menu has "Rename" and "Delete"; the dialog shows "Delete this document?" with "… its 2 pages … them back." (iOS) and "… its page … it back." (Android), "Keep document" (no change) and "Delete document"; the library opens with "Document deleted.", the document is not in the list, and the message is gone after a tab change. "Rename" closes the menu and does nothing (expected).
- Data: the delete of originals acted on all saved test documents (iOS 22, Android 23, titles recorded by the child, all from earlier checks). Only the two test documents were deleted; no batch stays; the pushed Android photo was removed.
- Not run: the screen-reader speech of the results (tool limit).
- Observations: (a) on Android the child saw no grey on the disabled Crop and Filter icons, but the code sets the `muted` tint (`document-toolbar.android.tsx:50-62`) and the buttons are disabled; the parent did not see the screenshots. (b) After the check, some old Android documents (16 Dec 18:57, 14 Dec 10:34) show the empty-page image in place of a thumbnail; the state before was not recorded. The delete of originals removes only `original_file` names (`original-<id>`), which are never page (`page-<id>`) or thumbnail (`page-<id>.thumbnail`) names (`page-file-names.ts:16-33`), and the document delete removes only the files of its own pages; thus the code does not connect it to T17.
- Parent review: T17 accepted. Metro stopped by the parent.

T18 points from T17: the VoiceOver and TalkBack speech of the storage and delete results and of the hint on the disabled Crop and Filter; the contrast of the disabled (`muted`) Crop and Filter icons on the Android toolbar against the enabled icons; the cause of the empty-page thumbnails of old Android documents (read failure of a thumbnail file, or files missing from earlier runs); the delete of crash-gap files (not in M1).

T16 plan (parent, 2026-12-17, from a read-only map; rules Q37):

- Facts: the photo import is `photo-picker.ts:18-39` (`launchImageLibraryAsync`, one asset) → `work-folder.ts:39-69` (moves the copy; a failed move deletes the source) → `import-photo.ts:78-257` → `codec.cpp:202-263` (stb_image 2.34, JPEG and PNG; header checks 64 MP and a 400 MB estimate; no limit on real allocations: `stb_image.h` uses `malloc`/`realloc`/`free`, PNG buffers grow at `:4352-4366` and `:5277`). `expo-image-picker` 58.0.10 has `allowsMultipleSelection`, `selectionLimit`, `orderedSelection`. `expo-file-system` 58.0.17 has `File.pickFileAsync` (iOS document picker as a copy; Android `ACTION_OPEN_DOCUMENT`, many files, persistent URI permission); its options form treats each error as a cancel. No PDF reader in the app; U7 names PDFKit and `PdfRenderer`. The draft store has `addDraftPage` (ordered) and `saveDraft`.
- T16.1, C++: an allocator with a hard limit for the stb decoder (all live bytes, `realloc` too, the output buffer released with `std::free` counted until its release), 400 MB, refused with the existing too-large error. Test first: a crafted PNG whose data needs more than its header says.
- T16.2, app: the "Import" dialog (Photos, Files), many photos (50, selection order), files through `expo-file-system` (copy in, never move a provider original), the 100-page check, progress with "Stop import", the skip and summary messages, single mode and retake rules. Test first: the import queue with fakes.
- T16.3, native: a local Expo module (PDFKit, `PdfRenderer`): page count, password check, page drawing at 300 dpi (at most 16 MP, white under transparent areas), HEIC/HEIF to JPEG; PDF pages keep their look (rule 5); native build and device check.
- Split (parent, after T16.2, for smaller reviews): T16.3 is now the app part of rule 5 only: a durable "PDF page" mark on a page (existing pages: not PDF), a batch or document filter change skips PDF pages, the filter panel of a PDF page says "PDF pages keep their look." with no filter, intensity or shadow controls; crop and rotate stay. T16.4 is the native module, the HEIC/HEIF conversion, the PDF import path (page count, password, drawing, no edge detection, no filter, no quality check), the native build and the T16 device check.

T16.1 code (decoder memory limit; route: delegated direct, one Codex writer, 4 files; parent review of the allocator):

- `codec.cpp:17-79`: a `thread_local` `DecodeBudget` that one decode sets (`:323-328`); `resizeDecoderBlock` (an aligned size header before each block; the old and the new block count together during a `realloc`; above the limit it returns null and keeps the refused size); `freeDecoderBlock` subtracts only inside a budget scope; `freeDecoderPixels` (`noexcept`, no budget) releases the output. `codec.hpp:39`: the limit parameter, 400 MB by default; a test can lower it, not raise it. `image.hpp:14-15`: the pixel owner takes the decoder's release function. One decode call (`stbi_load_from_file`, `:325`); the header read (`stbi_info2_from_file`) runs outside the scope.
- This corrects the T4 known limit "a specially made PNG ... can make the decoder use much more memory than the estimate".
- Writer evidence: RED 137 pass, 3 checks fail (allocations above the limit accepted); GREEN 139 pass: a 2-pixel PNG that expands to 33,816,577 bytes fails at 8 MB with the too-large error and passes at 76 MB; normal JPEG and PNG decode and release in loops under small limits. `test:native` 139, UBSan 139 (only the three old `%lld` warnings), `bun run specs` 2/2 with no change, `accuracy` 43.6 %, `bun run test` 846 + 14 + 41, typecheck, lint, format, `git diff --check`: pass. ASan not run (address-space limit of the Pi).
- Parent review: accepted. Note: the conservative `realloc` count can refuse a file slightly earlier than the real peak; a normal PNG does not grow its inflate buffer (stb starts at the expected size), so normal photos are not affected.
- T16.1 commits: `2142ba4` fix(image-pipeline), `fe171d5` docs(architecture), `1034afe` docs(odd); pushed `09eebe0..1034afe`. Checks: `test:native` 139, UBSan 139, `bun run specs` (in `packages/image-pipeline`) no change, `bun run test` 846 + 14 + 41, typecheck, lint, format, `git diff --check`: pass. Review assessment: medium, `review_due` false, `under_budget` (11,254 lines).

T16.2 code (many photos and image files; route: delegated direct, one Codex writer, 10 changed and 2 new files; parent review of the queue, the file picker and the texts; PDF and HEIC/HEIF come in T16.3):

- New: `capture/application/import-images.ts` (the 100-page check, one item at a time, stop after the current page, skip "unsupported" and "too-large", a storage failure stops the queue, `importSummary`, picker clean-up in `finally`), `capture/infrastructure/file-picker.ts` (JPEG and PNG; the native `pickFileAsync` with the same options record on iOS and Android; iOS inbox clean-up). Changed: `photo-picker.ts` (50 photos, ordered), `work-folder.ts` (copy a provider file in, never move or delete it), `import-photo.ts`, `photo-import.tsx` ("Importing page N of M", "Stop import", speech of the end text), `scan-screen.tsx:560-600` (HeroUI dialog "Import": "Photos", "Files", "Close"; it pauses auto capture and the shutter), `review-screen.tsx` (the summary in single mode), `composition-root.ts`.
- Texts: "Import" (hint "Choose photos or files to import."), "Photos" ("Opens the photo library."), "Files" ("Opens your files."), "You can also import photos or files.", "Importing page 3 of 12", "Stop import", "These files have 140 pages. Import up to 100 pages at a time.", "12 pages imported.", "1 page imported.", "Import stopped. 3 pages imported.", "11 pages imported. The app could not open 1 file.". Parent fix (inline): the library empty state "To add one, tap Scan, then Import a photo." becomes "… then Import.".
- Writer evidence: RED 49 pass / 7 fail (single-item code), adapter tests fail; GREEN 13 new tests; `bun run test` 859 + 14 + 41, typecheck, lint, format, `git diff --check`, both `expo export`: pass.
- Parent review: accepted. Points for the device check: the iOS inbox folder name (`tmp/<bundle id>-Inbox`), the photo order on Android, a real picker error, the progress and the speech.
- T16.2 commits: `df0bc00` feat(capture), `053325b` docs(architecture), `c6e076d` docs(odd); pushed `1034afe..c6e076d`. Checks: `bun run test` 859 + 14 + 41, typecheck, lint, format, `git diff --check`: pass. Review assessment: medium, `review_due` false, `under_budget` (12,072 lines).

T16.3 code (PDF pages keep their look; route: delegated direct, one Codex writer, 16 files; parent review of the storage of the mark):

- Model: `isPdf?: true` on `Page` (`library/domain/page.ts:29`) and `PDF_PAGE_SETTINGS` (`:54`: Original, intensity 1, shadows off). Storage: `pages.source = 'pdf'` (migration 2 column, no constraint, no new migration); written by `draftPageValues` (`sqlite-library.ts:189`) and by `create` (`:402`), read by `toPage` (`:159`); the batch source and the slip read it as `import` (`:283`).
- Rule 5: `filter-page.ts:66` (batch and document filter changes skip PDF pages), `render-page.ts:56` and `:74` (no quality warning; crop and turn use the PDF settings), `filter-preview.ts:42` and `filter-panel.tsx:52` (the text "PDF pages keep their look." and "Close" only, in both editors), `import-photo.ts:135` (a new photo takes the settings of the first page that is not a PDF page).
- For T16.4: spread `PDF_PAGE_SETTINGS` into each drawn page and pass the source `"import"` to the draft store.
- Writer evidence: focused RED 207 pass / 10 fail, GREEN 217 pass; `bun run test` 869 + 14 + 41, typecheck, lint, format, `git diff --check`, both `expo export`: pass.
- Parent review: accepted; the three write paths keep the mark; a retake of a PDF page with a photo removes it (correct: the new page is a photo).
- T16.3 commits: `c7eb096` feat(capture), `f2d45ba` docs(architecture), `fd171e0` docs(odd); pushed `c6e076d..fd171e0`. Checks: `bun run test` 869 + 14 + 41, typecheck, lint, format, `git diff --check`: pass. Review assessment: medium, `review_due` false, `under_budget` (12,289 lines).

T16.4 code (PDF and HEIC/HEIF import; route: delegated direct, one Codex writer, 14 changed and 11 new files; parent review of the Swift, the Kotlin and the queue):

- Module `apps/mobile/modules/document-import`: iOS `DocumentImportModule.swift` (PDFKit `isLocked`, page count; drawing on a white RGB context with the crop box ∩ media box and the rotation; ImageIO thumbnail with the transform and a maximum edge for 16 MP; JPEG 0.95 with no source properties), Android `DocumentImportModule.kt` (`PdfRenderer`, `SecurityException` = password; a white ARGB bitmap, `RENDER_MODE_FOR_DISPLAY`, default transform; `ImageDecoder` with a header listener, 64 MP refusal, target size for 16 MP; JPEG 95). Android `minSdkVersion` is 29, so `ImageDecoder` is always there. No config or package change.
- App: `import-content.ts` (type by bytes), `import-images.ts:47-180` (inspect and count all files first, the 100-page refusal, the PDF page step with `PDF_PAGE_SETTINGS`, the HEIF conversion, stop inside a PDF, a failed page keeps the earlier pages and counts the file once, the single-PDF password text), `file-picker.ts` and `photo-picker.ts` (MIME types; HEIC from Photos), `render-page.ts`, `composition-root.ts`. New text: "This PDF has a password. The app cannot open it.".
- Writer evidence: RED 153 pass / 19 fail, GREEN 176 pass (focused); `bun run test` 882 + 14 + 41, typecheck, lint, format, `git diff --check`, autolinking (both platforms list `document-import`), both `expo export`: pass. No native compile on the Pi.
- Parent review, defect found and fixed inline: the Swift code mapped the crop box to the pixel rectangle with `CGPDFPage.getDrawingTransform`, which makes a page smaller but never larger (confirmed: a public note says "CGPDFPageGetDrawingTransform won't scale up, we need to do it manually"). At 300 dpi the page would have been drawn at 72 dpi in the centre of a white image. Fix: map the crop box to a rectangle of its own size in points (rotation and crop offset, no scale), then `scaleBy` from points to pixels.
- Points for the device check: a 300-dpi size and sharp text on both systems; a turned page (`/Rotate 90`) and a page with a crop box; a password PDF alone and in a group; a 3-page PDF with "Stop import" after page 1; the 100-page refusal; HEIC from Files (orientation, no location); the iOS inbox folder; the photo order on Android.
- T16.4 commits: `1e3a256` feat(capture), `4b65a9d` docs(architecture), `116c905` docs(odd); pushed `fd171e0..116c905`. Checks: `bun run test` 882 + 14 + 41, typecheck, lint, format, `git diff --check`, autolinking on both platforms: pass. Review assessment: medium, `review_due` false, `under_budget` (13,172 lines).

T16 device check (MacBook, one Claude child; temporary clone at `116c905`, deleted after; test files made on the Mac with PDFKit, Core Graphics and ImageIO, no download; Metro on the Pi):

- Build: Android exit 0 (241 s), iOS exit 0 (389 s); the module compiled on both (Kotlin `compileDebugKotlin`, `libDocumentImport.a`); no `DocumentImport` warning or error. This also proves the parent fix of the iOS drawing scale.
- iOS (iPhone 18 Pro, iOS 27) and Android (Pixel 10 Pro, Android 17), each check pass on both systems unless written: the dialog "Import" with "Close", "Photos", "Files"; photo order 3, 1, 2 kept, "3 pages imported." (Android progress "Importing page 1 of 3" … "3 of 3"); `three.pdf` gives "3 pages imported." with no crop screen: page 1 fills the frame (border on the image edges), page 2 has the rotation of its PDFKit reference, page 3 shows only the crop box ("OUTSIDE" not shown).
- Measured page drawings (files caught in the work folder): A4 2479 × 3508 (300 dpi), the turned A4 page 3508 × 2479, the crop box page 1666 × 2083, the 2000-pt page 4000 × 4000 (16 MP cap), the HEIC original 3000 × 4000.
- PDF page: the filter panel shows only "PDF pages keep their look." and "Close"; crop opens with the full frame and Cancel changes nothing; Rotate turns the page 90° clockwise and the red stays red. Android: "Black and white" with "Apply to all pages" on a photo page changes the photo page; the red rectangle of the PDF page stays red.
- HEIC (orientation 6, GPS) from Files: one page, "UP" upright, the arrow up; the warning "The app did not find the page edges. Set the crop." (expected: the test image has no page).
- `locked.pdf` alone: "This PDF has a password. The app cannot open it.", no page. With `three.pdf`: "3 pages imported. The app could not open 1 file.". `thirty.pdf` with "Stop import": iOS "Import stopped. 5 pages imported." (the tap landed later than page 2), Android "Import stopped. 1 page imported."; the page counts agree. `many.pdf`: "These files have 101 pages. Import up to 100 pages at a time.", no page.
- Clean-up: `work` empty after each import on both systems; iOS: during a Files import `tmp/<bundle id>-Inbox/` holds the picked files and the app removes the folder after the import (only `tmp/TemporaryItems` stays). Android has no inbox folder. The batch was discarded on both systems; no document was saved; the test files were removed (the 3 test photos stay in the iOS photo library).
- Not run: the screen-reader speech of the progress and the end text (tool limit); a real picker error.
- Observations (not T16 defects): the review screen has no zoom, so the 6-pt line is not readable at the normal size (the spec has no zoom requirement; the measured 300-dpi size proves the drawing); on Android the child read the "Remove shadows" switch as on after "Black and white" (not tapped): the code keeps the page value on a filter change (`filter-panel.tsx:87-91`) and a new photo starts with shadow removal off (`import-photo.ts:130-133`), so the code does not explain it.
- Parent review: T16 accepted. Metro stopped by the parent.

T18 points from T16: the screen-reader speech of "Importing page N of M" and of the end text; a real picker error; on an Android phone, the value of the "Remove shadows" switch after a filter change on a new photo page (must stay off); HEIC from the Photos picker (Android) and from an iPhone photo library; a HEIC above 64 MP (refusal); a large PDF on a slow phone (time and memory).

Open owner point for later: a delete action for a document (no M1 task has one; the toolbar shows Rename and Delete with no action).

T15.1 code (lens list and timer; route: delegated direct, one Codex writer, 16 files; parent review of the texts, the camera choice and the layout):

- New: `capture/application/lenses.ts` (list and choice, key `capture.lastLens`), `shutter.ts` (one shutter entry, countdown on one deadline, announcements), `ui/camera-controls.tsx` (Timer button, Lens button with a HeroUI Native `Dialog`), `ui/use-shutter.ts`; changes in `scan-screen.tsx` (large number, "Cancel timer", the control row scrolls), `auto-capture.ts`, `page-jobs.ts` (a synchronous busy check), `document-camera.tsx`, `composition-root.ts`.
- Writer evidence: RED 18 + 1 + 3 fail; GREEN focused 97 pass; `bun run test` 839 + 14 + 41; typecheck, lint, `format:check`, `git diff --check`, both `expo export`: pass.
- Parent review, defect: the writer left out a virtual default camera ("the default can be a virtual camera on Android") and ranked only the separate cameras. On an Android phone whose CameraX default back camera is the logical main camera, this changes the main camera or gives "no back camera". This breaks the T7 rule (ARCHITECTURE "Lens"). Fix: Main is always the camera of `chooseMainBackCamera(getDefaultCamera("back"), devices)`, also when it is virtual; only the other entries leave out virtual cameras. Visual labels get a colon ("Timer: 3 s", "Lens: Main").

Fix and close of T15.1: Main is always the camera of `chooseMainBackCamera` with all devices (`document-camera.tsx:84`, `lenses.ts:8`); RED 6 pass / 2 fail, GREEN 8 pass; `bun run test` 841 + 14 + 41; typecheck, lint, format, `git diff --check`, both `expo export`: pass (writer). No wiring test for `document-camera.tsx` (no component test renderer). Commits `f7a0fdc` feat(capture), `e473034` docs(architecture), `2a5272e` docs(odd); pushed `b4fdb5e..2a5272e`. Review assessment: medium, `review_due` false, `under_budget` (10,393 lines). Mirror: 5 parts (new part #418), SHA-256 match.

T15.2 code (Light; route: delegated direct, one Codex writer, 20 files; parent review of the texts and the native glue):

- Native: `frameLightLevel` (`cpp/core/detect.cpp:700`, mean luma of the full Y plane without row padding; one more pass over the frame), `lightLevel` in `FrameOutline` (Nitro spec `:217`, generated `FrameOutline.hpp`), Android result `HybridFrameDetector.cpp:64`, iOS `measureFrame` (`DocumentSegmentation.mm:121-145`: one lock for the light level and the sharpness, also with no outline). No Kotlin or CMake change. Native builds pending (T15.3 device check).
- App: `scan-camera.ts` (Off / On / Auto, the Auto rule, limit 0.2 at `:76-78` with the T18 note), the "Light" button in `camera-controls.tsx`, `document-camera.tsx` (the frame thread checks each reading), `scan-screen.tsx`. Writer choices: focus loss or the background sets Off; a camera stop keeps the value but clears the Auto activation; a lens change starts a new wait; a mirrored frame has no reading.
- Writer evidence: native RED (no member `lightLevel`), GREEN all checks; TypeScript RED 4 + 3 fail, GREEN 7 and 28 pass; `bun run specs` 2/2; `test:native` and UBSan pass; `accuracy` 43.6 %; `bun run test` 842 + 14 + 41; typecheck, lint, format, `git diff --check`, both `expo export`: pass.

T15.2 commits: `f21e58b` feat(capture), `63920b6` docs(architecture), `f3b3aa0` docs(odd); pushed `2a5272e..f3b3aa0` (the commit child stopped at the Codex usage limit and continued by itself). Checks (commit child): `test:native` 137, `bun run test` 842 + 14 + 41, typecheck, lint, format, `git diff --check`: pass. Review assessment: medium, `review_due` false, `under_budget` (10,706 lines).

T15.3 code (volume keys; route: delegated direct, one Codex writer, 7 changed and 9 new files; parent review of the Kotlin and Swift code):

- New local Expo module `apps/mobile/modules/capture-buttons` (`setActive`, event `onCapturePress`): Android `CaptureButtonsPackage.kt` (a `ReactActivityHandler`; consumes both volume keys while active; one event on the first key down) and `CaptureButtonsModule.kt` (the active module in an atomic reference, cleared on destroy); iOS `CaptureButtonsModule.swift` (`AVCaptureEventInteraction`, iOS 17.2 and later, on the root view of the key window; an event on `.ended`). Autolinking finds the module on both platforms; no package, config or lock change.
- App: port and adapter, `use-shutter.ts` (one request function with the current timer), `scan-screen.tsx:235` (active only with focus, foreground, a ready and running camera, and the Lens list closed).
- Writer evidence: RED 3 shutter + 1 adapter fail, GREEN; `bun run test` 846 + 14 + 41; typecheck, lint, format, `git diff --check`, autolinking, both `expo export`: pass. No native compile on this machine.
- Parent review: the code follows Q36 rule 5. Points for the native build: Swift calls `@MainActor` methods from `DispatchQueue.main.async`; the iOS interaction sits on the root view of the key window. Points for T18: key consumption and no volume panel on a physical Android phone; iOS event delivery with a running capture session; the TalkBack volume shortcut still works.

T15.3 commits: `c485b01` feat(capture), `0229d9e` docs(architecture), `5eb0f52` docs(odd); pushed `f3b3aa0..5eb0f52`. Checks (commit child): `bun run test` 846 + 14 + 41, typecheck, lint, format, `git diff --check`: pass. Review assessment: medium, `review_due` false, `under_budget` (11,041 lines).

T15 device check (MacBook child, temporary clone at `5eb0f52`, deleted after; Metro on the Pi):

- Builds: Android (emulator-5554, Android 17.0) exit 0, 231 s, `:capture-buttons:compileDebugKotlin` ran; iOS (iPhone 18 Pro simulator, iOS 27.0) exit 0, 408 s, `CaptureButtonsModule.o` compiled. No warning or error about the module on either system (one old Swift warning in `backup-exclusion`: `InvalidFolderException` must restate `@unchecked Sendable`).
- iOS: the app starts; the scan screen shows "This device has no back camera." and "You can also import a photo." Camera controls and iOS volume keys: not run (no simulator camera) → T18.
- Android, pass: (1) only "Timer: Off" shows (Light and Lens hidden: no torch, one back camera); TalkBack text "Timer, Off". (2) "Timer: 3 s" / "3 seconds", "Timer: 10 s" / "10 seconds", "Timer: Off". (3) countdown 3, 2; Timer and "Import a photo" disabled; the shutter becomes "Cancel timer"; then 0 → 1 page. (4) cancel: no new page. (7) "Close", then "Continue": "Timer: Off" again, the batch keeps its page. (9) volume up 1 → 2 pages, volume down 2 → 3 pages; media volume 5 → 5; no volume panel. (10) long press (`adb input keyevent --longpress`): exactly one new page. (11) volume up starts the countdown; a second press cancels it, no new page.
- Android, not run: (5) Light and (6) Lens hidden, (13) no Lens list → T18.
- Android (12), reported as fail by the child; parent reading: on the review and the library the app does not keep the keys: the system audio log has one `ADJUST_RAISE` or `ADJUST_LOWER` event for each press there and none for the presses on the scan screen, and the volume panel shows on the library. But no stream volume changed (ring stream selected, 5 → 5). The brief expected the media stream to change; with no media playing the system adjusts the ring stream, so the expected value was wrong. Why the ring volume did not change on this emulator is not known. App behaviour (keys released outside the scan screen): pass by the audio log. A volume change outside the scan screen → T18 on a phone.
- Volume-key method: the device tool `hardware-button volume-up` / `volume-down` for single presses; `adb shell input keyevent --longpress` for check 10 (the tool has no long press).
- Defect (T15.1 UI): during a countdown the number and "Cancel timer" were faint over the white page. Cause: the countdown pill uses `camera-control` (white at 18 %, `#ffffff2e`) with white text; over white paper the contrast is near 1:1 (WCAG 1.4.3 fail). Fix (parent, inline, 2 files): new token `camera-scrim` (`#0b0f0cb3`, the camera colour at 70 %; white text on it over white paper is about 7.5:1) in `global.css`, used only by the countdown pill in `scan-screen.tsx`. The other camera buttons keep `camera-control`; their contrast over a white page that fills the preview → T18 check on a phone.
- Not a defect: "Done" stays enabled during a countdown; a tap moves the focus away, and focus loss cancels the countdown.
- Clean-up: the batch was discarded ("Discard", then "Discard pages"); no document saved; auto capture stays off (its first value); relay stopped, `adb reverse` removed, device sessions closed.
- Fix commits: `a70cc22` fix(capture), `c5878bd` docs(architecture), `c0ccee5` docs(odd); pushed `5eb0f52..c0ccee5`. Checks: `bun run test` 846 + 14 + 41, typecheck, lint, format, `git diff --check`: pass. Review assessment: medium, `review_due` false, `under_budget` (11,067 lines).
- Re-check (MacBook child, Android, installed build plus Metro): the pill is dark over the white page. Contrast from the screenshot pixels (WCAG 2): "Cancel timer" `#ffffff` on `#51534e` 7.79:1 (criterion 4.5:1), the number 7.79:1 (criterion 3:1): pass. `#51534e` is the expected mix of `#0b0f0c` at 70 % over the page. Data: "Timer: Off" on its old pill over the dark camera area 7.36:1. Shutter "Cancel timer": the countdown stops, 0 → 0 pages: pass.
- Finding (re-check): the pill says "Cancel timer" but a tap on it did nothing; the countdown went on and took a photo. A false action: a person who taps the words gets the photo. Fix (parent, inline, 1 file): the pill is a `PressableFeedback` with the shutter action (during a countdown it cancels); it stays hidden from the screen reader, which has the shutter as its one "Cancel timer" stop.
- Tap fix commits: `a425e6a` fix(capture), `a3c45e6` docs(architecture), `49dcfbd` docs(odd); pushed `c0ccee5..49dcfbd`. Checks: `bun run test` 846 + 14 + 41, typecheck, lint, format, `git diff --check`: pass. Review assessment: medium, `review_due` false, `under_budget` (11,074 lines).
- Re-check 2 (MacBook child, Android, Metro): (1) a tap on the number and (2) a tap on the words "Cancel timer" stop the countdown at once; the shutter shows "Take picture" again; 0 pages 12 s later: pass. (3) The shutter still cancels: pass. (5) With "Timer: Off", a tap where the pill was does nothing: pass. (4) The tool snapshot lists the pill as `[group] "10, Cancel timer"` and `[text] "10"`; the raw node is `clickable:true, focusable:false`; the shutter is `[button] "Cancel timer"`. Parent reading: as in the T14 re-check, the tool tree also lists views hidden from accessibility services, so this check neither proves nor disproves that TalkBack skips the pill: not proven → T18.

T18 points from T15: the lens list, Light (On, Auto with the 0.2 limit under auto exposure) and the torch on a physical phone; the iOS volume keys (iOS 17.2 and later, with a running capture session); on an Android phone, a volume change outside the scan screen and the TalkBack volume shortcut; TalkBack does not stop on the countdown pill; the contrast of the top camera buttons (`camera-control`) over a white page that fills the preview.

T15 plan (parent, 2026-12-17, from a read-only map; rules Q36):

- Facts: `react-native-vision-camera` 5.2.5: `factory.cameraDevices`, `getDefaultCamera("back")`, `getCameraForId(id)`, `CameraDevice.type` / `position` / `isVirtualDevice`; torch `"on" | "off"` only; photo flash has `"auto"` (not used); no hardware-button API. On Android the physical cameras of a logical camera report type `UNKNOWN`. The frame detector gets the Y plane (Android) or the pixel buffer (iOS) but returns no light level (`capture/infrastructure/frame-outline-detector.ts:83-115`). Settings: `SettingStore` port (`shared/application/settings.ts`), SQLite adapter, examples `export.lastFolder` and the auto-capture setting (`composition-root.ts:547-568`). Camera screen: `capture/ui/scan-screen.tsx` (controls at `:343-552`; shutter and auto capture both call `takePicture()`, `:218-241`); `pageJobs()` allows one job at a time. No volume-key package; Android can consume keys through an Expo `ReactActivityHandler`; iOS through `AVCaptureEventInteraction` (to verify).
- T15.1, app: lens list and kept choice (`capture.lastLens`), timer with countdown, announcements and cancel, one shutter-request entry that the volume keys use later. Test first: lens choice, timer state, one photo.
- T15.2, native and app: a light level from the frame detector, Light Off / On / Auto. Test first: the Auto decision.
- T15.3, native: a local module for the volume keys (Kotlin, Swift), native build and device check of T15.

T13 is done (2026-12-16). T14 history: shadow removal (F29), rules Q32 to Q35.

T14 plan (parent, 2026-12-16, from a read-only map; rules Q32):

- Facts: `enhance.cpp:10-104` divides each channel by a local paper level (90th percentile in 64 px blocks, 3 x 3 block maximum, interpolated), then a contrast table; all filters except Original use it (`filter.cpp:15-105`). Likely cause of the glare halo: a clipped spot raises the block percentile and the 3 x 3 maximum spreads it (not yet proved). `Page.removeShadows` and `pages.remove_shadows` exist since migration 1 (always false, no effect). `processed.shadowsRemoved` is always false at save (`batch.ts:99-116`). `filterPages` skips a page when filter and intensity do not change. `process` and `previewFilter` take no shadow argument. The test set has 5 photos labelled `shadow` (3 plain, 2 books). Recorded preview times: Pi Colour 61 ms; Android emulator Auto 683 ms (over 500 ms before T14; emulator, not a phone).
- T14.1, native: a shadow step in C++ used only when the switch is on (off gives the same bytes as today); a `removeShadows` argument on `process` and `previewFilter` (Nitro, port, adapter); a tool `bun run shadows` on the 5 shadow photos, hard-shadow copies made by code and the T13 glare copies, with the Q32 (6) limits; test first; UBSan; time on the Pi.
- T14.2, app: new pages on, retake keeps, the setting passes on every render path (capture, import, crop, rotate, filter, saved document), `filterPages` does not skip a page whose switch changed; the switch in the filter panel (hidden for Original); `shadowsRemoved` at save; native build and device check.

T13 plan (parent, 2026-12-14, from a read-only map):

- Facts: `frameSharpness` (`cpp/core/sharpness.cpp`) is the sum of |Laplacian| over the sum of the gradient on edge samples, on a grid of 640 px or less; on the test set sharp photos give 0.23 to 1.09 (median 0.77) and a 3 x 3 blur gives a median of 0.26 (`steady-page.ts:37-43`); it takes a `GrayFrame` and a quad. No glare measure exists. `processPhoto` frees the source at `process.cpp:60`; the measure runs on the crop before `applyFilter` (`:62`). `PageRun` → `PipelineRun` → `ports.ts` carry the results. The Q20 flag lives in the `crop_quad` JSON (wrong home for quality). The test set has 100 photos with no blur or glare labels.
- T13.1, native: `cpp/core/quality.{hpp,cpp}` with a page sharpness on a still image (a 640-px grey copy of the crop) and a glare share (clipped, flat, near-white regions of the crop); `process` returns both and the warning kind; a calibration tool on the test set with code-made copies (a Gaussian blur of sigma 2.5 px on the 1,024-px photo; a soft saturated spot of 2 % of the page area at a seeded place) that reports the false-warning and found rates; the limits as constants that meet Q31 (7). Test first in `core-tests.cpp`; UBSan.
- T13.2, app: the warning kind on the page (a new nullable column in a migration), `BatchPage`, Keep page, the retake rule; the strip mark, the review Alert with the Q31 texts, "Retake" and "Keep page", the order after the Q20 warning; native build and device check.

T11 is done (2026-12-14). T12 history (share and save, F09): the share sheet and the folder picker from the export sheet, the last folder kept, the clean-up of the export folder after the share sheet and at each start, the `exported` event only on success, and a fixed `routes` row for the share sheet in a new migration. Open owner point for later: a delete action for a document (no M1 task has one).

T12 plan (parent, 2026-12-14, from a read-only map; rules Q30):

- Facts: the `exported` event needs `routeId`, `routeName` and `host` (`document-event.ts:22-28`); `append` sets `documents.route_id` in the same transaction; `describeStep` always writes "Sent to your …" and the closing line has two fixed texts; `RouteKind` has no share kind; the Library and the scan line read `sampleRouteRepository` (no SQLite route repository); `cleanUpOnce` does not empty `cache/export`; `expo-file-system` 58.0.17 has `Directory.pickDirectoryAsync(initialUri)` (Android: persisted tree permission; iOS: security-scoped URL for the session only) and `createFile`; `expo-sharing` is not installed; its `shareAsync(url)` shares one file and resolves when the sheet closes, with no completion result on either system.
- T12.1, storage and slip: migration 3 with the two fixed routes (kinds `share` and `folder`, an empty host); a SQLite `RouteRepository` in place of the sample routes (no default route in M1, thus the scan line says "Stays on this phone"); the slip step and the closing line for each kind; the Library tags; the export folder emptied at each start; use cases that write the `exported` event for a share or a save. Test first: the migration, the event rule, the slip texts.
- T12.2, share and save: `expo-sharing`; ports for the share sheet and the folder picker and their adapters; the last folder in the settings; the two buttons, the disabled Share for more than one image and its line; the clean-up after the share sheet, a save and a cancel; no file replaced; native build and device check (a document provider such as Nextcloud if one is on the simulator, else the local Files provider).

T10b is done (2026-12-14). T11 history: PDF writer and export (F08, rules Q29).

T11 plan (parent, 2026-12-14, from a read-only map):

- Facts: the pipeline has no PDF code and no PNG encoder (stb has `stbi_write_png_to_func`, used only by the tests). The saved page is a JPEG at quality 90 with no metadata, 16 MP or less; a PDF can embed it as it is (DCTDecode). Native code reads plain files, thus the app writes a plain copy to `cache/work` and removes it in `finally` (the `render-page.ts` pattern). Never export `originalFile` (EXIF). The page order comes from `pagesOf` (F04). The `export` module exists (`export/domain`, `export/application`). The Share buttons have no action (T12 adds the share sheet).
- Technical decisions: a physical size for each page: on A4 (210 x 297 mm) or Letter (8.5 x 11 in) the image fits inside, centred; Fit to image gives a page with the image aspect and a long edge of 297 mm. The dpi of a quality sets the pixel size of the image on that physical size; the app never makes an image larger. A size step list from high to low for the target size: High, Medium, Small, then a last step of 100 dpi JPEG 40 (the smallest file). PNG ignores the JPEG quality and uses the dpi only. Export runs in the one edit queue (`inBatchOrder`).
- T11.1, native: a C++ PDF writer (PDF 1.4, one DCTDecode image for each page, the page size in points, the title in the Info dictionary, nothing more, atomic write); a PNG encoder; one heavy-job method that makes an export page from a page file (resize to a pixel size, JPEG at a quality or PNG); a method that writes a PDF from JPEG files and page sizes. Tests: a valid PDF structure (xref offsets, page count, MediaBox), the JPEG bytes unchanged inside, the title, no other metadata; PNG round trip. UBSan.
- T11.2, application: `export/domain` (the page size and quality rules, the file names); `export/application` export use case (the plain copies, the native calls, the target size steps, the "cannot reach" result with the smallest size, cleanup); the kept export choices; the composition root. Tests first.
- T11.3, UI and device check: the export sheet from "Share" (format, page size, quality or target size, Export), the result in a temporary folder (T12 shares it); native build; device check (10 pages in 5 s or less, the target size, the file names).

T10b history: crop and filter for a page of a saved document (F35). The filter applies to all pages of the document (Q28); the crop to one page.

T10b plan (parent, 2026-12-13, from a read-only map):

- Facts: no port replaces a page of a saved document; `replaceDraftPage` refuses one (`is_draft = 1` guard, `sqlite-library.ts:311-317`). The thumbnail is the file `<imageFile>.thumbnail`; the Library takes the first page by SQL, thus a new page 1 needs no extra write. `DocumentStore.pagesOf` gives the pages. `useDocument` reads only on mount. `CropScreen` and `FilterPanel` are free of the batch; `useFilterPreview`, `crop-batch.tsx`, `pageWithOriginal`, `renderBatchPage`, `openFilterPreview` and `filterBatch` depend on the draft store. A page change is not an event (decision 4 of the storage proposal).
- Decisions (technical): a new port method `replaceDocumentPage(documentId, page)` with an `is_draft = 0` guard (the draft method stays the guard of the batch); one render core with an injected store write, in `capture/application`; the filter goes page by page, one transaction each, as `filterBatch`; saved-document edits use the same edit queue as the batch; Crop and Filter of a saved document open as full-screen editors in the dark editor theme, as the crop editor of the batch.
- T10b.1, storage and use cases: the port method and its SQLite code with tests; the generic render core; `openDocumentCrop`, `cropDocumentPage`, `openDocumentFilterPreview`, `filterDocument`; a page list for the document screen (from `pagesOf`); the composition root.
- T10b.2, UI: page selection on the document screen and a read again on focus; "Crop" and "Filter" in the document toolbar (iOS and Android); the crop and filter routes for a saved document (reuse `CropScreen` and `FilterPanel`; `useFilterPreview` gets the open and apply functions); then the device check.

Metro on the Pi: start it from a child that stays alive during the device check (a child's background processes stop some time after the child ends); use `--max-workers 2`.

T10.3 plan (done, 2026-12-13):

- T10.3a, native and application: a stateless preview in two native steps. `preparePreview(inputPath, corners, outputPath, maxEdge)` decodes the original one time, crops and turns it, makes it smaller (long edge 1280) and writes the unfiltered page to the work folder. `previewFilter(basePath, outputPath, filter, intensity)` decodes that small page, applies the filter and writes a JPEG; each slider move uses only this step. Use cases: open, render and close a preview for a page of the batch; `filterBatch` (the filter and the intensity for all pages, Q26, one page at a time in the batch queue); a new page of a batch gets the filter of the batch, which is the filter of its first page (Q27); a retake keeps its filter (Q25). Known difference: `enhance` uses blocks of 64 px, thus the preview at 1280 px can look a little different from the full page.
- T10.3b, UI: "Filter" in the review action row, `TagGroup` for the 7 filters, `Slider` (hidden for Original) with increment and decrement actions for the screen reader, the preview of T10.3a while the slider moves (500 ms limit), `filterBatch` on release; native build and device check on the MacBook (the 500 ms figure, VoiceOver and TalkBack values of the slider).
