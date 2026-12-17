import { expect, test } from "bun:test";

import { importContent } from "./import-content";

const bytes = (text: string) => new TextEncoder().encode(text);

test("identify an image from its first bytes", () => {
  expect(importContent(Uint8Array.of(255, 216, 255))).toBe("jpeg");
  expect(importContent(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10))).toBe("png");
  expect(importContent(Uint8Array.of(137, 80, 78, 71))).toBe("unsupported");
  expect(importContent(bytes("scan.pdf"))).toBe("unsupported");
});

test("read the PDF mark only in the first 1024 bytes", () => {
  expect(importContent(bytes(" ".repeat(1019) + "%PDF-"))).toBe("pdf");
  expect(importContent(bytes(" ".repeat(1020) + "%PDF-"))).toBe("unsupported");
});

test("read a HEIF brand only in the brand fields of the file type box", () => {
  for (const brand of ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]) {
    expect(importContent(bytes("\0\0\0\x10ftyp" + brand + "0000"))).toBe("heif");
    expect(importContent(bytes("\0\0\0\x14ftypabcd0000" + brand))).toBe("heif");
  }
  expect(importContent(bytes("\0\0\0\x10ftypabcdheicmif1"))).toBe("unsupported");
  expect(importContent(bytes("\0\0\0\x10abcdheic0000"))).toBe("unsupported");
});
