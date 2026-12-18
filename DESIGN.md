# Design

This file records mockup v2. The mockup shows the light theme only. The dark values in this file are derived and are not approved yet.

## Principle

Navigation is native on each system. One custom component, the routing slip, is the same on the two systems.

## House rules

- No gradients.
- No decorative shapes.
- No monospace text.
- No tiny uppercase labels.
- No hairline dividers where spacing or a tone step can separate things.
- Running text is in full ink.

## Native parts

Use the real system components and materials. Do not imitate them.

### Android, Material Design 3

- Library: search bar, filter chips, list, extended FAB "Scan" above a navigation bar with 3 destinations (Library, Routes, Settings).
- Document: top app bar with back and overflow; bottom app bar with Crop, Sign, Text and a primary Share FAB.

### iOS 26, Liquid Glass

- Library: large title "Documents", filter pills, inset grouped list, floating glass tab bar (Library, Routes, Settings) with a separate round tinted Scan button.
- Document: glass round Back and Share buttons, a centred inline title, a floating glass toolbar (Crop, Sign, Text, More).

## Colours

### Routing slip (same on the two systems)

| Token                                | Light     | Dark (derived) |
| ------------------------------------ | --------- | -------------- |
| Paper                                | `#fffffb` | `#1a211c`      |
| Ink                                  | `#14201a` | `#eef3e9`      |
| Secondary ink                        | `#46524a` | `#b9c4b8`      |
| Marker (the only accent of the slip) | `#dff24a` | `#dff24a`      |
| Text on marker                       | `#14201a` | `#14201a`      |

### Android roles (green source colour)

| Role                      | Light     | Dark (derived) |
| ------------------------- | --------- | -------------- |
| Primary                   | `#256a41` | `#8fd8a0`      |
| On primary                | `#ffffff` | `#00391a`      |
| Primary container         | `#aaf5bb` | `#06522a`      |
| On primary container      | `#00210e` | `#aaf5bb`      |
| Secondary container       | `#d0e8d2` | `#374b3b`      |
| On secondary container    | `#0c1f12` | `#d0e8d2`      |
| Surface                   | `#f5fbf3` | `#0f1511`      |
| Surface container         | `#eff6ed` | `#1b211c`      |
| Surface container high    | `#e6eee4` | `#252c26`      |
| Surface container highest | `#dde6db` | `#303731`      |
| On surface                | `#171d18` | `#dee4dc`      |
| On surface variant        | `#414942` | `#c0c9bf`      |

### iOS

| Role | Light     | Dark (derived) |
| ---- | --------- | -------------- |
| Tint | `#1d7a45` | `#4cc27a`      |

Backgrounds, grouped list surfaces and labels on iOS use the system values, with one exception: secondary text in the light scheme uses the secondary label colour at 80% opacity (`#3c3c43cc`), not 60%. The 60% value gives a contrast of approximately 3.4:1 on white, which is below WCAG AA.

### Page and camera (same in the two schemes, added in the first round)

The mockup gives no values for these. They are assumptions.

| Token          | Value       | Use                                               |
| -------------- | ----------- | ------------------------------------------------- |
| Page           | `#fffffb`   | A scanned page and its thumbnail                  |
| Page action    | `#1d7a45`   | An action on the page colour, for example "Undo"  |
| Camera         | `#0b0f0c`   | Background of the Scan screen                     |
| On camera      | `#ffffff`   | Text and icons on the camera image                |
| Camera control | `#ffffff2e` | Background of a round control on the camera image |

### Status colours (T18.2)

Text in these colours, and the HeroUI mixes of them, must reach 4.5:1 (WCAG 2.2 AA). The HeroUI default red and amber did not.

- Danger: `#d70015` light, `#ff6961` dark (Q41). Error text, the danger Alert title and the destructive action.
- Warning: `#d48000` (iOS) and `#c87000` (Android) light, `#f7b750` dark (Q42). The title and the icon of the warning Alert mix to about `#8a5300` in light mode.

## Screens

### 1. Library

- Search field with the placeholder "Search documents".
- Filters: All, Receipts, Letters, ID.
- Document rows. Each row has a page thumbnail, a title, a line such as "2 pages · 1 Dec", and a route tag.
- Route tag "Phone only": ink background, paper-coloured text.
- Route tag "Phone → Paperless" or "Phone → NAS": marker background, ink text.

### 2. Scan

- Full-screen camera.
- Close and Torch buttons at the top.
- Below them, a paper-coloured strip: "Goes to **your Paperless-ngx**" with a "Change" action. The route shows before capture.
- The detected page has a 3 px edge outline and 4 round corner handles in the marker colour.
- Hint pill "Hold still" in the marker colour.
- Mode selector: Document, ID card, Book, Receipts.
- Bottom row: last page thumbnail with a page count badge, shutter, "Done".

### 3. Document

- Page preview with "1 of 2".
- Below it, the routing slip.

## Routing slip

A paper card with corner radius 6 and the heading "Where this scan went". Below the heading is an ordered trail: a 12 px ink dot for each step, joined by a 4 px ink bar.

Steps in the sample:

1. "Captured" / "2 pages · 1 Dec, 14:02"
2. "Cleaned and read on this phone" / "Shadows removed · 412 words found"
3. "Encrypted on this phone" / "Only your passcode opens it"
4. "Sent to your Paperless-ngx" / "paperless.home · 14:03"

The last step in the sample leaves the phone. A step that leaves the phone has a 16 px marker-coloured dot with a 4 px ink ring.

Below the trail is one bold line with the marker behind the text. The line says only what the app can prove. For a scan with no export: "This scan did not leave this phone." For a scan with one or more exports: "The app sent this scan only to the routes above." The app makes no statement about company servers, because it cannot know who operates the host of a route.

A step shows the year only when it is not the current year, for example "1 Dec 2025, 14:02".

The routing slip is a mockup proposal. It is not in the v1 spec. It reads a log of processing and export events for each document.

## Sample documents

| Title              | Pages | Date   | Route      |
| ------------------ | ----- | ------ | ---------- |
| Electricity bill   | 2     | 1 Dec  | Paperless  |
| Rent contract 2026 | 6     | 28 Nov | Phone only |
| Pharmacy receipt   | 1     | 27 Nov | Paperless  |
| Passport           | 2     | 20 Nov | Phone only |
| Bank letter        | 1     | 14 Nov | NAS        |
| Car insurance      | 3     | 9 Nov  | Phone only |
