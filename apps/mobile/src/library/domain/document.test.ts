import { describe, expect, test } from "bun:test";

import { filterDocuments } from "./document";
import type { Document } from "./document";

function document(overrides: Partial<Document> & Pick<Document, "id">): Document {
  return {
    title: "Untitled",
    docType: "other",
    pageCount: 1,
    createdAt: new Date("2026-11-01T10:00:00Z"),
    routeId: null,
    firstPageFile: null,
    ...overrides,
  };
}

const bill = document({
  id: "bill",
  title: "Electricity bill",
  docType: "receipt",
  createdAt: new Date("2026-12-01T13:02:00Z"),
});
const contract = document({
  id: "contract",
  title: "Rent contract 2026",
  docType: "letter",
  createdAt: new Date("2026-11-28T09:00:00Z"),
});
const passport = document({
  id: "passport",
  title: "Passport",
  docType: "id",
  createdAt: new Date("2026-11-20T09:00:00Z"),
});
const insurance = document({
  id: "insurance",
  title: "Car insurance",
  docType: "other",
  createdAt: new Date("2026-11-09T09:00:00Z"),
});

const shuffled = [passport, insurance, bill, contract];

function ids(documents: readonly Document[]) {
  return documents.map((item) => item.id);
}

describe("filterDocuments", () => {
  test("gives all documents, newest first, when there is no filter and no query", () => {
    expect(ids(filterDocuments(shuffled, { docType: "all", query: "" }))).toEqual([
      "bill",
      "contract",
      "passport",
      "insurance",
    ]);
  });

  test("keeps only the documents of the selected type", () => {
    expect(ids(filterDocuments(shuffled, { docType: "receipt", query: "" }))).toEqual(["bill"]);
    expect(ids(filterDocuments(shuffled, { docType: "letter", query: "" }))).toEqual(["contract"]);
    expect(ids(filterDocuments(shuffled, { docType: "id", query: "" }))).toEqual(["passport"]);
  });

  test("finds a title without regard to letter case", () => {
    expect(ids(filterDocuments(shuffled, { docType: "all", query: "RENT" }))).toEqual(["contract"]);
  });

  test("ignores spaces around the query", () => {
    expect(ids(filterDocuments(shuffled, { docType: "all", query: "  pass " }))).toEqual([
      "passport",
    ]);
  });

  test("finds text in the middle of a title", () => {
    expect(ids(filterDocuments(shuffled, { docType: "all", query: "insur" }))).toEqual([
      "insurance",
    ]);
  });

  test("applies the type filter and the query together", () => {
    expect(ids(filterDocuments(shuffled, { docType: "receipt", query: "contract" }))).toEqual([]);
    expect(ids(filterDocuments(shuffled, { docType: "letter", query: "contract" }))).toEqual([
      "contract",
    ]);
  });

  test("does not change the input list", () => {
    const input = [...shuffled];
    filterDocuments(input, { docType: "all", query: "" });
    expect(input).toEqual(shuffled);
  });
});
