// Examines an APK file for unexpected permissions, proprietary classes, libraries and models.
// Usage: bun run check:apk <file.apk>
// Exit code 0: no findings. Exit code 1: findings. Exit code 2: incorrect use or the permission check could not run.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { readDefinedClasses } from "./apk/dex";
import { type Finding, findProprietaryClasses, findProprietaryEntries } from "./apk/proprietary";
import { listEntries, readEntry } from "./apk/zip";
import { findUnexpectedPermissions } from "./check-apk-permissions";

function findAapt2(): string {
  for (const sdk of [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT]) {
    if (!sdk) continue;
    const folder = join(sdk, "build-tools");
    if (!existsSync(folder)) continue;
    const versions = readdirSync(folder)
      .filter((name) => /^\d+\.\d+\.\d+/.test(name))
      .sort((a, b) => Bun.semver.order(b, a));
    for (const version of versions) {
      const tool = join(folder, version, "aapt2");
      if (existsSync(tool)) return tool;
    }
  }
  throw new Error(
    "Cannot find aapt2. Install Android SDK Build Tools and set ANDROID_HOME or ANDROID_SDK_ROOT.",
  );
}

const DEX_ENTRY = /^classes\d*\.dex$/;

const path = process.argv[2];
if (!path) {
  console.error("Usage: bun run check:apk <file.apk>");
  process.exit(2);
}

const zip = new Uint8Array(readFileSync(path));
const entries = listEntries(zip);
const findings: Finding[] = findProprietaryEntries(entries.map((entry) => entry.name));
try {
  const dump = execFileSync(findAapt2(), ["dump", "permissions", path], { encoding: "utf8" });
  for (const item of findUnexpectedPermissions(dump)) {
    findings.push({ rule: "Unexpected permission", item });
  }
} catch (error) {
  console.error("Permission check failed:", error instanceof Error ? error.message : error);
  process.exit(2);
}

let classCount = 0;
for (const entry of entries.filter((item) => DEX_ENTRY.test(item.name))) {
  const classes = readDefinedClasses(readEntry(zip, entry));
  classCount += classes.length;
  findings.push(...findProprietaryClasses(classes));
}

for (const finding of findings) {
  console.log(`${finding.rule}: ${finding.item}`);
}

const counts = new Map<string, number>();
for (const finding of findings) {
  counts.set(finding.rule, (counts.get(finding.rule) ?? 0) + 1);
}
console.log("");
console.log(`File: ${path}`);
console.log(`Entries examined: ${entries.length}. Classes examined: ${classCount}.`);
for (const [rule, count] of counts) {
  console.log(`${rule}: ${count}`);
}
console.log(`Findings: ${findings.length}`);
process.exit(findings.length > 0 ? 1 : 0);
