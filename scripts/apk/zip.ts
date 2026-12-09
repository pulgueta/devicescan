// A small ZIP reader for APK files. It reads the central directory and decompresses
// stored and deflated entries. It does not read ZIP64 files (an APK is smaller than 4 GB).
import { inflateRawSync } from "node:zlib";

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
}

const END_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;

const decoder = new TextDecoder();

function viewOf(zip: Uint8Array): DataView {
  return new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
}

// Gives the entries in the order of the central directory.
export function listEntries(zip: Uint8Array): ZipEntry[] {
  const view = viewOf(zip);
  // The end record is 22 bytes plus a comment of 65,535 bytes or less.
  let end = -1;
  for (let offset = zip.length - 22; offset >= Math.max(0, zip.length - 22 - 0xffff); offset -= 1) {
    if (view.getUint32(offset, true) === END_SIGNATURE) {
      end = offset;
      break;
    }
  }
  if (end < 0) {
    throw new Error("The file is not a ZIP file.");
  }

  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const entries: ZipEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (view.getUint32(offset, true) !== CENTRAL_SIGNATURE) {
      throw new Error(`The central directory is not correct at entry ${index}.`);
    }
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    entries.push({
      name: decoder.decode(zip.subarray(offset + 46, offset + 46 + nameLength)),
      method: view.getUint16(offset + 10, true),
      compressedSize: view.getUint32(offset + 20, true),
      localHeaderOffset: view.getUint32(offset + 42, true),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

// Gives the uncompressed data of one entry.
export function readEntry(zip: Uint8Array, entry: ZipEntry): Uint8Array {
  const view = viewOf(zip);
  const header = entry.localHeaderOffset;
  if (view.getUint32(header, true) !== LOCAL_SIGNATURE) {
    throw new Error(`The local header of ${entry.name} is not correct.`);
  }
  const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
  const data = zip.subarray(start, start + entry.compressedSize);
  if (entry.method === STORED) {
    return data;
  }
  if (entry.method === DEFLATED) {
    return inflateRawSync(data);
  }
  throw new Error(`The compression method ${entry.method} of ${entry.name} is not supported.`);
}
