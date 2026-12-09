import { describe, expect, test } from "bun:test";

import { findProprietaryClasses, findProprietaryEntries } from "./proprietary";

describe("findProprietaryClasses", () => {
  test("finds each proprietary package by its type descriptor", () => {
    const findings = findProprietaryClasses([
      "Lcom/google/android/gms/common/GoogleApiAvailability;",
      "Lcom/google/firebase/FirebaseApp;",
      "Lcom/google/mlkit/vision/barcode/BarcodeScanner;",
      "Lcom/google/android/play/core/review/ReviewManager;",
      "Lcom/android/installreferrer/api/InstallReferrerClient;",
      "Lcom/google/android/datatransport/Transport;",
    ]);

    expect(findings.map((finding) => finding.rule)).toEqual([
      "Google Play Services",
      "Firebase",
      "ML Kit",
      "Google Play Core",
      "Play Install Referrer",
      "Google Data Transport",
    ]);
    expect(findings[0]?.item).toBe("com/google/android/gms/common/GoogleApiAvailability");
  });

  test("does not find open-source Google and Android packages", () => {
    const findings = findProprietaryClasses([
      "Landroidx/core/app/ActivityCompat;",
      "Lcom/google/android/material/button/MaterialButton;",
      "Lcom/google/gson/Gson;",
      "Lcom/google/common/collect/ImmutableList;",
      "Lcom/facebook/react/ReactActivity;",
      "Lexpo/modules/kotlin/AppContext;",
    ]);

    expect(findings).toEqual([]);
  });

  test("matches a full package segment only", () => {
    const findings = findProprietaryClasses([
      "Lcom/google/android/gmsx/Other;",
      "Lcom/google/android/playground/Other;",
      "Lcom/google/firebasex/Other;",
    ]);

    expect(findings).toEqual([]);
  });

  test("ignores array and primitive descriptors", () => {
    expect(findProprietaryClasses(["I", "[Lcom/google/firebase/FirebaseApp;"])).toEqual([]);
  });
});

describe("findProprietaryEntries", () => {
  test("finds a proprietary native library in each ABI folder", () => {
    const findings = findProprietaryEntries([
      "lib/arm64-v8a/libbarhopper_v3.so",
      "lib/x86_64/libbarhopper_v3.so",
      "lib/arm64-v8a/libhermesvm.so",
    ]);

    expect(findings).toEqual([
      { rule: "Proprietary native library", item: "lib/arm64-v8a/libbarhopper_v3.so" },
      { rule: "Proprietary native library", item: "lib/x86_64/libbarhopper_v3.so" },
    ]);
  });

  test("finds the ML Kit model files", () => {
    const findings = findProprietaryEntries([
      "assets/mlkit_barcode_models/barcode_ssd_mobilenet_v1_dmp25_quant.tflite",
      "assets/app.config",
    ]);

    expect(findings).toEqual([
      {
        rule: "ML Kit model file",
        item: "assets/mlkit_barcode_models/barcode_ssd_mobilenet_v1_dmp25_quant.tflite",
      },
    ]);
  });

  test("does not find a library with a similar name outside the lib folder", () => {
    expect(findProprietaryEntries(["assets/libbarhopper_v3.so.txt", "res/raw/mlkit.json"])).toEqual(
      [],
    );
  });
});
