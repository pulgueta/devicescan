// Reads the classes that a DEX file defines.
// Format: https://source.android.com/docs/core/runtime/dex-format

const MAGIC = "dex\n";
const STRING_IDS = 0x38;
const TYPE_IDS = 0x40;
const CLASS_DEFS = 0x60;
const CLASS_DEF_SIZE = 32;

const decoder = new TextDecoder();

// Gives the type descriptor of each class in the class definition table, for example
// `Lcom/example/MainActivity;`. Types that the file only refers to are not in the result.
export function readDefinedClasses(dex: Uint8Array): string[] {
  if (dex.length < 0x70 || decoder.decode(dex.subarray(0, 4)) !== MAGIC) {
    throw new Error("The data is not a DEX file.");
  }
  const view = new DataView(dex.buffer, dex.byteOffset, dex.byteLength);
  const u32 = (offset: number) => view.getUint32(offset, true);

  const stringIdsOffset = u32(STRING_IDS + 4);
  const typeIdsOffset = u32(TYPE_IDS + 4);
  const classCount = u32(CLASS_DEFS);
  const classDefsOffset = u32(CLASS_DEFS + 4);

  const readString = (index: number): string => {
    let offset = u32(stringIdsOffset + index * 4);
    // Skip the uleb128 count of UTF-16 code units.
    while ((dex[offset] ?? 0) & 0x80) {
      offset += 1;
    }
    offset += 1;
    const end = dex.indexOf(0, offset);
    // The data is MUTF-8. Type descriptors of Java packages are ASCII, so UTF-8 decoding is correct for them.
    return decoder.decode(dex.subarray(offset, end));
  };

  const classes: string[] = [];
  for (let index = 0; index < classCount; index += 1) {
    const typeIndex = u32(classDefsOffset + index * CLASS_DEF_SIZE);
    classes.push(readString(u32(typeIdsOffset + typeIndex * 4)));
  }
  return classes;
}
