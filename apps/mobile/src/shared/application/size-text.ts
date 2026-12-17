export const BYTES_PER_TENTH_MB = 100_000;

export function sizeText(bytes: number) {
  if (bytes < BYTES_PER_TENTH_MB) return "Less than 0.1 MB";
  return (Math.round(bytes / BYTES_PER_TENTH_MB) / 10).toFixed(1) + " MB";
}
