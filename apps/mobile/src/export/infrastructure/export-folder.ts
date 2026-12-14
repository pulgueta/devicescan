import { Directory, File, Paths } from "expo-file-system";

import type { ExportFolder } from "../application/ports";

const directory = () => new Directory(Paths.cache, "export");
const file = (name: string) => new File(directory(), name);

export const exportFolder: ExportFolder = {
  clear: async () => {
    const folder = directory();
    if (folder.exists) folder.delete();
    folder.create({ intermediates: true });
  },
  // Decode the file name too. A title can contain a number sign or a percent sign.
  path: (name) => decodeURIComponent(file(name).uri.replace(/^file:\/\//, "")),
  moveIn: async (path, name) => new File("file:///", path).moveSync(file(name)),
};
