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

    await picker().picker.pickPhoto();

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

    expect(await photos.pickPhoto()).toBe("id1-photo");
    expect(moved).toEqual([["file:///cache/ImagePicker/photo.jpg", "id1-photo"]]);
  });

  test("gives null and moves nothing when the person cancels", async () => {
    result = { canceled: true, assets: null };
    const { picker: photos, moved } = picker();

    expect(await photos.pickPhoto()).toBeNull();
    expect(moved).toEqual([]);
  });
});
