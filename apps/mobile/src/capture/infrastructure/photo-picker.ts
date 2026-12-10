import {
  launchImageLibraryAsync,
  UIImagePickerPreferredAssetRepresentationMode,
} from "expo-image-picker";

import type { PhotoPicker } from "../application/ports";

type Deps = {
  /** Moves the copy of the picker into the work folder with the name. */
  moveIn: (uri: string, name: string) => Promise<void>;
  newId: () => string;
};

/**
 * The system photo picker through expo-image-picker. The system picker needs no permission, thus
 * this adapter asks for none. The app config turns off the permissions of the package.
 */
export function systemPhotoPicker({ moveIn, newId }: Deps): PhotoPicker {
  return {
    pickPhoto: async () => {
      const result = await launchImageLibraryAsync({
        mediaTypes: "images",
        allowsEditing: false,
        allowsMultipleSelection: false,
        // 1 keeps the file of the photo. A lower value encodes the photo again.
        quality: 1,
        exif: false,
        base64: false,
        // iOS: a HEIC photo comes as a JPEG file. The pipeline reads only JPEG and PNG files.
        preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      const asset = result.assets?.[0];
      if (result.canceled || asset === undefined) return null;

      // The picker puts its copy in the cache folder of the app. The move keeps all plain files of
      // a job in the work folder, which the app empties at each start.
      const name = `${newId()}-photo`;
      await moveIn(asset.uri, name);
      return name;
    },
  };
}
