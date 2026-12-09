import { describe, expect, test } from "bun:test";

import { readDefinedClasses } from "./dex";

const HEADER_SIZE = 0x70;

// Makes a small DEX file with a string table, a type table and class definitions.
// `classes` holds the indexes in `strings` of the defined classes.
function makeDex(strings: string[], classes: number[]): Uint8Array {
  const encoder = new TextEncoder();
  const stringIdsOffset = HEADER_SIZE;
  const typeIdsOffset = stringIdsOffset + strings.length * 4;
  const classDefsOffset = typeIdsOffset + strings.length * 4;
  let dataOffset = classDefsOffset + classes.length * 32;

  const stringData = strings.map((value) => {
    const bytes = encoder.encode(value);
    // uleb128 length (values here are less than 128), the bytes, and a 0 byte.
    const item = new Uint8Array(bytes.length + 2);
    item[0] = value.length;
    item.set(bytes, 1);
    const offset = dataOffset;
    dataOffset += item.length;
    return { item, offset };
  });

  const dex = new Uint8Array(dataOffset);
  const view = new DataView(dex.buffer);
  dex.set(encoder.encode("dex\n039\0"), 0);
  view.setUint32(0x38, strings.length, true);
  view.setUint32(0x3c, stringIdsOffset, true);
  // Each type uses the string with the same index.
  view.setUint32(0x40, strings.length, true);
  view.setUint32(0x44, typeIdsOffset, true);
  view.setUint32(0x60, classes.length, true);
  view.setUint32(0x64, classDefsOffset, true);

  stringData.forEach(({ item, offset }, index) => {
    view.setUint32(stringIdsOffset + index * 4, offset, true);
    view.setUint32(typeIdsOffset + index * 4, index, true);
    dex.set(item, offset);
  });
  classes.forEach((typeIndex, index) => {
    view.setUint32(classDefsOffset + index * 32, typeIndex, true);
  });
  return dex;
}

describe("readDefinedClasses", () => {
  test("gives the descriptor of each defined class", () => {
    const dex = makeDex(
      ["Lcom/example/A;", "Ljava/lang/Object;", "Lcom/google/android/gms/B;"],
      [0, 2],
    );

    expect(readDefinedClasses(dex)).toEqual(["Lcom/example/A;", "Lcom/google/android/gms/B;"]);
  });

  test("does not give a type that the file only refers to", () => {
    const dex = makeDex(["Lcom/example/A;", "Lcom/google/firebase/FirebaseApp;"], [0]);

    expect(readDefinedClasses(dex)).toEqual(["Lcom/example/A;"]);
  });

  test("refuses data that is not a DEX file", () => {
    expect(() => readDefinedClasses(new Uint8Array(HEADER_SIZE))).toThrow("not a DEX file");
  });
});
