// Examines an APK file for proprietary classes, native libraries and model files.
// Usage: bun run check:apk <file.apk>
// Exit code 0: no findings. Exit code 1: findings. Exit code 2: incorrect use.
import { readFileSync } from "node:fs";

import { readDefinedClasses } from "./apk/dex";
import { type Finding, findProprietaryClasses, findProprietaryEntries } from "./apk/proprietary";
import { listEntries, readEntry } from "./apk/zip";

const DEX_ENTRY = /^classes\d*\.dex$/;

const path = process.argv[2];
if (!path) {
  console.error("Usage: bun run check:apk <file.apk>");
  process.exit(2);
}

const zip = new Uint8Array(readFileSync(path));
const entries = listEntries(zip);
const findings: Finding[] = findProprietaryEntries(entries.map((entry) => entry.name));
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
