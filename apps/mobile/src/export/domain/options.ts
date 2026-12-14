export type ExportFormat = "pdf" | "jpeg" | "png";
export type PageSize = "fit" | "a4" | "letter";
export type Quality = "small" | "medium" | "high";
export type ExportSize =
  | { kind: "quality"; quality: Quality }
  | { kind: "target"; megabytes: number };
export type ExportChoices = { format: ExportFormat; pageSize: PageSize; size: ExportSize };

export const DEFAULT_EXPORT_CHOICES: ExportChoices = {
  format: "pdf",
  pageSize: "fit",
  size: { kind: "quality", quality: "medium" },
};

export function isTargetSize(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0.1 && value <= 100;
}

/** Give the largest whole number of bytes that does not exceed the target. */
export function targetBytesFor(megabytes: number): number {
  const nearest = Math.round(megabytes * 1_000_000);
  return nearest / 1_000_000 > megabytes ? nearest - 1 : nearest;
}

export function isExportChoices(value: unknown): value is ExportChoices {
  if (
    typeof value !== "object" ||
    value === null ||
    !("format" in value) ||
    !("pageSize" in value) ||
    !("size" in value)
  )
    return false;
  const { format, pageSize, size } = value;
  if (format !== "pdf" && format !== "jpeg" && format !== "png") return false;
  if (pageSize !== "fit" && pageSize !== "a4" && pageSize !== "letter") return false;
  if (typeof size !== "object" || size === null || !("kind" in size)) return false;
  if (size.kind === "target") return "megabytes" in size && isTargetSize(size.megabytes);
  return (
    size.kind === "quality" &&
    "quality" in size &&
    (size.quality === "small" || size.quality === "medium" || size.quality === "high")
  );
}

export const TARGET_STEPS = ["high", "medium", "small", "smallest"] as const;
export type ExportStep = (typeof TARGET_STEPS)[number];

// High uses the saved JPEG. Only a PNG conversion needs the pipeline at this step.
export const JPEG_QUALITY = { high: 90, medium: 75, small: 60, smallest: 40 };
const DPI = { medium: 200, small: 150, smallest: 100 };
const A4_LONG_EDGE = 841.8898;
type Pixels = { width: number; height: number };
type Paper = { widthPt: number; heightPt: number };

export function paperSize({ width, height }: Pixels, size: PageSize): Paper {
  const long = size === "letter" ? 792 : A4_LONG_EDGE;
  let short = size === "letter" ? 612 : 595.2756;
  if (size === "fit") short = (long * Math.min(width, height)) / Math.max(width, height);
  return width > height ? { widthPt: long, heightPt: short } : { widthPt: short, heightPt: long };
}

/** Use the size of the image inside the paper, not the full paper. */
export function pixelLimits(
  { width, height }: Pixels,
  { widthPt, heightPt }: Paper,
  step: ExportStep,
): Pixels {
  if (step === "high") return { width, height };
  const dpi = DPI[step];
  // Divide last. A rounded scale can take one pixel off a full edge.
  const fitsWidth = widthPt * height <= heightPt * width;
  const edgePt = fitsWidth ? widthPt : heightPt;
  const edgePx = fitsWidth ? width : height;
  const pixels = (length: number) =>
    Math.max(1, Math.floor((length * edgePt * dpi) / (edgePx * 72)));
  return { width: pixels(width), height: pixels(height) };
}

export function exportFileName(title: string, format: ExportFormat, pageNumber = 1): string {
  const name = title.replace(/[/\\:*?"<>|\p{Cc}]/gu, "-").trim() || "Scan";
  if (format === "pdf") return name + ".pdf";
  return name + " - " + pageNumber + (format === "jpeg" ? ".jpg" : ".png");
}
