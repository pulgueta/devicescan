import { fromByteArray } from "react-native-quick-base64";

/** Makes a `data:` URI from the bytes of a JPEG file, so that an image shows with no file on disk. */
export function jpegDataUri(bytes: Uint8Array) {
  return `data:image/jpeg;base64,${fromByteArray(bytes)}`;
}
