// Rules for the proprietary code that the F-Droid package must not contain.

export interface Finding {
  rule: string;
  item: string;
}

const CLASS_RULES = [
  { rule: "Google Play Services", prefix: "com/google/android/gms/" },
  { rule: "Firebase", prefix: "com/google/firebase/" },
  { rule: "ML Kit", prefix: "com/google/mlkit/" },
  { rule: "Google Play Core", prefix: "com/google/android/play/" },
  { rule: "Play Install Referrer", prefix: "com/android/installreferrer/" },
  { rule: "Google Data Transport", prefix: "com/google/android/datatransport/" },
] as const;

const NATIVE_LIBRARIES = new Set(["libbarhopper_v3.so"]);

// `descriptors` are DEX type descriptors, for example `Lcom/google/firebase/FirebaseApp;`.
export function findProprietaryClasses(descriptors: Iterable<string>): Finding[] {
  const findings: Finding[] = [];
  for (const descriptor of descriptors) {
    if (!descriptor.startsWith("L") || !descriptor.endsWith(";")) {
      continue;
    }
    const name = descriptor.slice(1, -1);
    const match = CLASS_RULES.find(({ prefix }) => name.startsWith(prefix));
    if (match) {
      findings.push({ rule: match.rule, item: name });
    }
  }
  return findings;
}

// `names` are the entry names of the APK file.
export function findProprietaryEntries(names: Iterable<string>): Finding[] {
  const findings: Finding[] = [];
  for (const name of names) {
    const parts = name.split("/");
    const fileName = parts.at(-1) ?? "";
    if (parts.length === 3 && parts[0] === "lib" && NATIVE_LIBRARIES.has(fileName)) {
      findings.push({ rule: "Proprietary native library", item: name });
    } else if (name.startsWith("assets/mlkit")) {
      findings.push({ rule: "ML Kit model file", item: name });
    }
  }
  return findings;
}
