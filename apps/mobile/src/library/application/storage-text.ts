import { sizeText } from "@/shared/application/size-text";

export function originalsView(bytes: number | null | undefined) {
  if (bytes === undefined)
    return { kind: "loading", text: "Reading the space of original photos." };
  if (bytes === null)
    return { kind: "failed", text: "The app could not read the space of original photos." };
  if (bytes === 0) return { kind: "empty", text: "No original photos." };
  return {
    kind: "ready",
    text: `${sizeText(bytes)}. The app uses them to change the crop and the filter of saved pages.`,
  };
}

export function originalsResult(result: { bytes: number } | null) {
  if (!result) return "The original photos were not deleted. Try again.";
  return `Original photos deleted. ${sizeText(result.bytes)} is free now.`;
}

export function deleteDocumentText(pageCount: number) {
  if (pageCount === 1)
    return "The app deletes this document and its page from the phone. You cannot get it back.";
  return `The app deletes this document and its ${pageCount} pages from the phone. You cannot get them back.`;
}
