import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { withPlugins } from "expo/config-plugins";

import config from "../app.config";
import withNoCameraExtras from "./with-no-camera-extras";

test("the release manifest removes unused permissions and keeps the camera", async () => {
  const root = mkdtempSync(join(tmpdir(), "manifest-"));
  try {
    const plugin = withNoCameraExtras({});
    await plugin.mods.android.dangerous({ modRequest: { platformProjectRoot: root } });
    const xml = readFileSync(join(root, "app/src/release/AndroidManifest.xml"), "utf8");
    for (const permission of [
      "ACCESS_NETWORK_STATE",
      "INTERNET",
      "SYSTEM_ALERT_WINDOW",
      "VIBRATE",
      "USE_BIOMETRIC",
      "USE_FINGERPRINT",
    ]) {
      expect(xml).toContain(
        `<uses-permission android:name="android.permission.${permission}" tools:node="remove" />`,
      );
      expect(config.android.blockedPermissions).not.toContain(`android.permission.${permission}`);
    }
    expect(xml).not.toContain("android.permission.CAMERA");
    expect(xml).not.toContain("DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("SecureStore adds no Face ID text to the iOS property list", async () => {
  const plugins = config.plugins.filter(
    (entry) => (Array.isArray(entry) ? entry[0] : entry) === "expo-secure-store",
  );
  const app = withPlugins(
    { ...config, _internal: { projectRoot: join(import.meta.dir, "..") } },
    plugins,
  );
  const { modResults } = await app.mods.ios.infoPlist({ modRequest: {}, modResults: {} });
  expect(modResults).not.toHaveProperty("NSFaceIDUsageDescription");
});
