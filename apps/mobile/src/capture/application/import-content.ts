const brands = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);

/** Read only the header. A provider can give a wrong file name or type. */
export function importContent(header: Uint8Array) {
  const bytes = header.subarray(0, 1024);
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg";
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return "png";
  const text = String.fromCharCode(...bytes);
  if (text.slice(4, 8) === "ftyp") {
    const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(0);
    const end = size === 0 ? bytes.length : Math.min(size, bytes.length);
    // Skip the minor version after the main brand.
    for (let i = 8; i + 4 <= end; i += 4) {
      if (i !== 12 && brands.has(text.slice(i, i + 4))) return "heif";
    }
  }
  return text.includes("%PDF-") ? "pdf" : "unsupported";
}
