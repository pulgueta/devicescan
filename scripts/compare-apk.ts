// Compares two APK files entry by entry: the entry names and a SHA-256 of each uncompressed entry.
// Usage: bun run compare:apk <first.apk> <second.apk>
// Exit code 0: the content is the same (signature files are not part of this rule).
// Exit code 1: the content is different. Exit code 2: incorrect use.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { compareEntries } from "./apk/compare";
import { listEntries, readEntry } from "./apk/zip";

const [firstPath, secondPath] = process.argv.slice(2);
if (!firstPath || !secondPath) {
  console.error("Usage: bun run compare:apk <first.apk> <second.apk>");
  process.exit(2);
}

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

function read(path: string) {
  const zip = new Uint8Array(readFileSync(path));
  const entries = listEntries(zip);
  const digests = new Map(entries.map((entry) => [entry.name, sha256(readEntry(zip, entry))]));
  return { zip, names: entries.map((entry) => entry.name), digests };
}

const first = read(firstPath);
const second = read(secondPath);
const result = compareEntries(first.digests, second.digests);

const print = (title: string, names: string[]) => {
  console.log(`${title}: ${names.length}`);
  for (const name of names) {
    console.log(`  ${name}`);
  }
};

for (const [label, path, apk] of [
  ["First", firstPath, first],
  ["Second", secondPath, second],
] as const) {
  console.log(`${label}: ${path}`);
  console.log(`  ${apk.zip.length} bytes, ${apk.names.length} entries, SHA-256 ${sha256(apk.zip)}`);
}
console.log(`Same file bytes: ${sha256(first.zip) === sha256(second.zip) ? "yes" : "no"}`);
console.log(
  `Same entry order: ${first.names.join("\n") === second.names.join("\n") ? "yes" : "no"}`,
);
console.log(`Entries with the same content: ${result.same}`);
print("Entries with different content", result.different);
print("Entries only in the first file", result.onlyInFirst);
print("Entries only in the second file", result.onlyInSecond);
print("Signature files with different content", result.signatureDifferent);

const contentSame =
  result.different.length === 0 &&
  result.onlyInFirst.length === 0 &&
  result.onlyInSecond.length === 0;
console.log(`Result: ${contentSame ? "the content is the same" : "the content is different"}`);
process.exit(contentSame ? 0 : 1);
