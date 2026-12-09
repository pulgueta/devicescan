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

A folder exists only when it has code. Do not make empty folders.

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
  global.css           The theme tokens.
```

## Dependency rule

- `domain` imports only domain code. It does not import React, React Native, Expo, HeroUI Native or Uniwind.
- `application` imports `domain` and defines ports. It does not import React Native, Expo, HeroUI Native, Uniwind, `infrastructure` or `ui`.
- `infrastructure` implements the ports.
- `ui` calls `application`.
- A route in `src/app` stays thin. It reads the route parameters and renders a screen from a feature.

Oxlint enforces the rules for `domain` and `application` with `no-restricted-imports`. Refer to `.oxlintrc.json`.

## Styling rule

- Do not use `StyleSheet`.
- Do not use an inline `style` object. The only exception is a value that cannot be a class, for example dynamic geometry. Add an `oxlint-disable-next-line` comment that gives the reason.
- Use `className` with the HeroUI theme tokens and the Tailwind spacing and size scale. This applies to HeroUI Native components and to React Native layout primitives.
- Do not use raw palette classes such as `bg-green-600`.
- Do not use arbitrary colour values such as `bg-[#fff]`.
- Colours come only from the tokens in `apps/mobile/src/global.css`. `DESIGN.md` is the source of the values.
- A native navigation prop that needs a colour value gets it from the theme with `useThemeColor` or `useCSSVariable`.
- Native Material 3 and iOS system components are permitted outside HeroUI Native, for example the tab bar and the Android FAB.

Oxlint enforces the first two rules. A review enforces the others.

## Navigation

Navigation uses the native components of each system: a native stack and native tabs from Expo Router. The Scan control is a separate button beside the tab bar on iOS and an extended FAB on Android.

## Identity

`brand.json` at the repository root holds the display name, the slug, the URL scheme, the iOS bundle identifier and the Android package. `apps/mobile/app.config.ts` reads it. No other file holds these values.
