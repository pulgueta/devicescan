export type DocType = "receipt" | "letter" | "id" | "other";

export type Document = {
  id: string;
  title: string;
  docType: DocType;
  pageCount: number;
  createdAt: Date;
  /** The route that received this document. `null` while the document is only on the phone. */
  routeId: string | null;
  /** The name of the image file of the first page. `null` when the document has no page. */
  firstPageFile: string | null;
};

export type LibraryFilter = {
  docType: "all" | Exclude<DocType, "other">;
  query: string;
};

export function filterDocuments(documents: readonly Document[], filter: LibraryFilter) {
  const query = filter.query.trim().toLowerCase();

  return documents
    .filter(
      (document) =>
        (filter.docType === "all" || document.docType === filter.docType) &&
        document.title.toLowerCase().includes(query),
    )
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}
