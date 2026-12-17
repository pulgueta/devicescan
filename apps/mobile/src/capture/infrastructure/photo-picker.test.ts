import { describe, expect, mock, test } from "bun:test";

// expo-image-picker is a native module. This fake keeps the options of each call and gives the
// result that a test sets.
const calls: unknown[] = [];
let result: { canceled: boolean; assets: { uri: string }[] | null } = {
  canceled: false,
  assets: [{ uri: "file:///cache/ImagePicker/photo.jpg" }],
};
void mock.module("expo-image-picker", () => ({
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: "compatible" },
  launchImageLibraryAsync: async (options: unknown) => {
    calls.push(options);
    return result;
  },
}));

const { systemPhotoPicker } = await import("./photo-picker");

function picker() {
  const moved: [uri: string, name: string][] = [];
  return {
    moved,
    picker: systemPhotoPicker({
      clear: async () => undefined,
      moveIn: async (uri, name) => {
        moved.push([uri, name]);
      },
      newId: () => "id1",
    }),
  };
}

describe("systemPhotoPicker", () => {
  test("opens the system picker for one photo, with no editing, no EXIF and a compatible file", async () => {
    calls.length = 0;

    await picker().picker.pick(false);

    expect(calls).toEqual([
      {
        mediaTypes: "images",
        allowsEditing: false,
        allowsMultipleSelection: false,
        quality: 1,
        exif: false,
        base64: false,
        preferredAssetRepresentationMode: "compatible",
      },
    ]);
  });

  test("moves the copy of the picker into the work folder and gives its name", async () => {
    result = { canceled: false, assets: [{ uri: "file:///cache/ImagePicker/photo.jpg" }] };
    const { picker: photos, moved } = picker();

    const [item] = await photos.pick(false);
    expect(await item?.pickPhoto()).toBe("id1-photo");
    expect(moved).toEqual([["file:///cache/ImagePicker/photo.jpg", "id1-photo"]]);
  });

  test("gives no photo and moves nothing when the person cancels", async () => {
    result = { canceled: true, assets: null };
    const { picker: photos, moved } = picker();

    expect(await photos.pick(true)).toEqual([]);
    expect(moved).toEqual([]);
  });
});

test("asks for up to 50 photos and uses the order from the picker", async () => {
  result = { canceled: false, assets: [{ uri: "b" }, { uri: "a" }] };
  const { picker: photos, moved } = picker();
  const [first, second] = await photos.pick(true);
  expect(calls.at(-1)).toMatchObject({
    mediaTypes: "images",
    allowsMultipleSelection: true,
    selectionLimit: 50,
    orderedSelection: true,
  });
  expect(moved).toEqual([]);
  await first?.pickPhoto();
  await second?.pickPhoto();
  expect(moved.map(([uri]) => uri)).toEqual(["b", "a"]);
});
