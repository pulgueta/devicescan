import { expect, test } from "bun:test";

import { findUnexpectedPermissions } from "./check-apk-permissions";

const release = `package: org.example.app
permission: org.example.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION
uses-permission: name='android.permission.CAMERA'
uses-permission: name='org.example.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'
`;

test("the camera and the package receiver permission give no findings", () => {
  expect(findUnexpectedPermissions(release)).toEqual([]);
});

test("report extra declarations and requests, including requests with an SDK limit", () => {
  const dump =
    release +
    `permission: org.example.app.EXTRA
uses-permission: name='android.permission.INTERNET'
uses-permission: name='android.permission.WRITE_EXTERNAL_STORAGE' maxSdkVersion='28'
uses-permission-sdk-23: name='android.permission.USE_FINGERPRINT'
`;
  expect(findUnexpectedPermissions(dump)).toEqual([
    "org.example.app.EXTRA",
    "android.permission.INTERNET",
    "android.permission.WRITE_EXTERNAL_STORAGE",
    "android.permission.USE_FINGERPRINT",
  ]);
});

test("the receiver permission must belong to the package in the APK", () => {
  const dump =
    release + "uses-permission: name='org.other.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'";
  expect(findUnexpectedPermissions(dump)).toEqual([
    "org.other.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION",
  ]);
});

test("do not accept an empty or unreadable permission dump", () => {
  expect(() => findUnexpectedPermissions("")).toThrow();
  expect(() => findUnexpectedPermissions(release + "uses-permission: unknown")).toThrow();
});
