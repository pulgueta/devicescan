import { expect, test } from "bun:test";

import config from "../app.config";
import withReproducibleAndroid from "./with-reproducible-android";

async function appGradle(app, contents = "android {\n}\n") {
  const plugin = withReproducibleAndroid({ ...app });
  const result = await plugin.mods.android.appBuildGradle({
    ...plugin,
    modRequest: {},
    modResults: { contents },
  });
  return result.modResults.contents;
}

test("only release builds select a version code for the requested ABI", async () => {
  const gradle = await appGradle(config);
  expect(gradle).toContain('onVariants(selector().withBuildType("release"))');
  expect(gradle).toContain('findProperty("reactNativeArchitectures")');
  expect(gradle).toContain("output.versionCode.set(");
  expect(await appGradle(config, gradle)).toBe(gradle);
});

test("the release codes use the base version from the app config", () => {
  expect(withReproducibleAndroid.releaseVersionCodes({ android: { versionCode: 27 } })).toEqual({
    multiple: 270,
    single: { "armeabi-v7a": 271, x86: 272, "arm64-v8a": 273, x86_64: 274 },
  });
});

test("prebuild updates the release codes when the base changes", async () => {
  const gradle = await appGradle({ android: { versionCode: 1 } });
  expect(gradle).toContain('"arm64-v8a": 13');
  const next = await appGradle({ android: { versionCode: 2 } }, gradle);
  expect(next).not.toContain('"arm64-v8a": 13');
  expect(next).toContain('"arm64-v8a": 23');
});
