import ExpoModulesCore
import Foundation

internal final class InvalidFolderException: GenericException<String> {
  override var reason: String {
    "The folder path is not valid: \(param)"
  }
}

/// Excludes a folder of the app, and all files in it, from the iCloud and Finder backup.
/// The library database key stays on this device, thus a restored library does not open.
public class BackupExclusionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BackupExclusion")

    // Makes the folder when it is not there, then sets the flag on it.
    AsyncFunction("excludeFolder") { (path: String) in
      var url = try folderURL(path)
      try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try url.setResourceValues(values)
    }

    // Reads the flag from the file system. Fails when the folder is not there.
    AsyncFunction("isFolderExcluded") { (path: String) -> Bool in
      let url = try folderURL(path)
      let values = try url.resourceValues(forKeys: [.isExcludedFromBackupKey])
      return values.isExcludedFromBackup ?? false
    }
  }
}

/// Accepts a plain path (expo-sqlite) or a file URI (expo-file-system).
private func folderURL(_ path: String) throws -> URL {
  if path.hasPrefix("file://") {
    guard let url = URL(string: path), url.isFileURL else {
      throw InvalidFolderException(path)
    }
    return url
  }
  guard path.hasPrefix("/") else {
    throw InvalidFolderException(path)
  }
  return URL(fileURLWithPath: path, isDirectory: true)
}
