import { describe, expect, test } from "bun:test";

import { compareEntries, isSignatureEntry } from "./compare";

describe("isSignatureEntry", () => {
  test("finds the JAR signature files", () => {
    expect(isSignatureEntry("META-INF/MANIFEST.MF")).toBe(true);
    expect(isSignatureEntry("META-INF/CERT.SF")).toBe(true);
    expect(isSignatureEntry("META-INF/CERT.RSA")).toBe(true);
    expect(isSignatureEntry("META-INF/KEY.EC")).toBe(true);
    expect(isSignatureEntry("META-INF/KEY.DSA")).toBe(true);
  });

  test("does not find other META-INF files", () => {
    expect(isSignatureEntry("META-INF/androidx.core_core.version")).toBe(false);
    expect(isSignatureEntry("META-INF/services/kotlinx.Foo")).toBe(false);
    expect(isSignatureEntry("META-INF/sub/CERT.SF")).toBe(false);
  });
});

describe("compareEntries", () => {
  test("gives the entries that are different, missing or the same", () => {
    const first = new Map([
      ["classes.dex", "aa"],
      ["lib/arm64-v8a/libapp.so", "bb"],
      ["assets/only-first", "cc"],
      ["META-INF/CERT.SF", "s1"],
    ]);
    const second = new Map([
      ["classes.dex", "aa"],
      ["lib/arm64-v8a/libapp.so", "b2"],
      ["assets/only-second", "dd"],
      ["META-INF/CERT.SF", "s2"],
    ]);

    expect(compareEntries(first, second)).toEqual({
      same: 1,
      different: ["lib/arm64-v8a/libapp.so"],
      onlyInFirst: ["assets/only-first"],
      onlyInSecond: ["assets/only-second"],
      signatureDifferent: ["META-INF/CERT.SF"],
    });
  });

  test("gives sorted lists", () => {
    const result = compareEntries(
      new Map([
        ["b", "1"],
        ["a", "1"],
      ]),
      new Map([
        ["b", "2"],
        ["a", "2"],
      ]),
    );

    expect(result.different).toEqual(["a", "b"]);
  });
});
