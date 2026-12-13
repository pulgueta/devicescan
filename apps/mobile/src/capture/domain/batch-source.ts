import type { CaptureSource } from "@/library/domain/document-event";

/**
 * The source of the `captured` event of a saved batch: `import` only when each page is an import,
 * else `camera`.
 */
export function batchSource(sources: readonly CaptureSource[]): CaptureSource {
  return sources.length > 0 && sources.every((source) => source === "import") ? "import" : "camera";
}
