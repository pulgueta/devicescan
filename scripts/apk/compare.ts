// Compares the entries of two APK files.

export interface Comparison {
  same: number;
  different: string[];
  onlyInFirst: string[];
  onlyInSecond: string[];
  // JAR signature files. They are different when the signing key or the signed content is different.
  signatureDifferent: string[];
}

const SIGNATURE_FILE = /^META-INF\/[^/]+\.(SF|RSA|DSA|EC)$/;

export function isSignatureEntry(name: string): boolean {
  return name === "META-INF/MANIFEST.MF" || SIGNATURE_FILE.test(name);
}

// `first` and `second` map each entry name to a digest of the uncompressed entry.
export function compareEntries(
  first: ReadonlyMap<string, string>,
  second: ReadonlyMap<string, string>,
): Comparison {
  const result: Comparison = {
    same: 0,
    different: [],
    onlyInFirst: [],
    onlyInSecond: [],
    signatureDifferent: [],
  };
  for (const [name, digest] of first) {
    const other = second.get(name);
    if (other === undefined) {
      result.onlyInFirst.push(name);
    } else if (other === digest) {
      result.same += 1;
    } else if (isSignatureEntry(name)) {
      result.signatureDifferent.push(name);
    } else {
      result.different.push(name);
    }
  }
  for (const name of second.keys()) {
    if (!first.has(name)) {
      result.onlyInSecond.push(name);
    }
  }
  result.different.sort();
  result.onlyInFirst.sort();
  result.onlyInSecond.sort();
  result.signatureDifferent.sort();
  return result;
}
