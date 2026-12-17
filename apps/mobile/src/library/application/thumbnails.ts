import type { PageFiles } from "./ports";

type Deps = {
  pageFiles: Pick<PageFiles, "read">;
  /** Makes a URI that an image component shows, from the bytes of a JPEG file. */
  toDataUri: (bytes: Uint8Array) => string;
  /** The largest number of thumbnails that the cache keeps. */
  capacity: number;
};

/**
 * Decrypts thumbnails in memory and keeps the most recently used ones, so that a scroll of the
 * Library does not decrypt them again. No plain thumbnail goes to the disk.
 */
export function createThumbnailCache({ pageFiles, toDataUri, capacity }: Deps) {
  // A Map keeps the order of insertion. The last entry is the most recently used.
  const entries = new Map<string, Promise<string>>();

  return {
    remove(name: string) {
      entries.delete(name);
    },
    get(name: string): Promise<string> {
      const cached = entries.get(name);
      if (cached !== undefined) {
        entries.delete(name);
        entries.set(name, cached);
        return cached;
      }

      const request = pageFiles.read(name).then(toDataUri);
      entries.set(name, request);
      // A failed read does not stay, so that the next request tries again.
      request.catch(() => {
        if (entries.get(name) === request) entries.delete(name);
      });
      for (const oldest of entries.keys()) {
        if (entries.size <= capacity) break;
        entries.delete(oldest);
      }
      return request;
    },
  };
}
