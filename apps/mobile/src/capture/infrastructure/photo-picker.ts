import {
  launchImageLibraryAsync,
  UIImagePickerPreferredAssetRepresentationMode,
} from "expo-image-picker";

import type { ImagePicker } from "../application/import-images";

type Deps = {
  /** Moves the copy of the picker into the work folder with the name. */
  moveIn: (uri: string, name: string) => Promise<void>;
  clear: () => Promise<void>;
  newId: () => string;
};

/**
 * The system photo picker through expo-image-picker. The system picker needs no permission, thus
 * this adapter asks for none. The app config turns off the permissions of the package.
 */
export function systemPhotoPicker({ moveIn, newId, clear }: Deps): ImagePicker {
  return {
    clear,
    pick: async (multiple) => {
      const result = await launchImageLibraryAsync({
        mediaTypes: "images",
        allowsEditing: false,
        allowsMultipleSelection: multiple,
        ...(multiple ? { selectionLimit: 50, orderedSelection: true } : {}),
        // 1 keeps the file of the photo. A lower value encodes the photo again.
        quality: 1,
        exif: false,
        base64: false,
        // iOS: a HEIC photo comes as a JPEG file. The pipeline reads only JPEG and PNG files.
        preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (result.canceled) return [];
      // Android can use a system picker that does not support the selection order.
      // Keep the order that the picker gives us.
      return result.assets.map(({ uri }) => ({
        pickPhoto: async () => {
          const name = `${newId()}-photo`;
          try {
            await moveIn(uri, name);
          } catch (error) {
            if (result.assets.length === 1) throw error;
            throw new Error("Cannot open the file.", { cause: error });
          }
          return name;
        },
      }));
    },
  };
}
