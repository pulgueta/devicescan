import { describe, expect, test } from "bun:test";

import type { Route } from "@/export/domain/route";

import type { Document } from "../domain/document";
import { listLibraryRows } from "./library-rows";

const paperless: Route = {
  id: "paperless",
  kind: "paperless",
  shortName: "Paperless",
  fullName: "Paperless-ngx",
  host: "paperless.home",
};
const nas: Route = { id: "nas", kind: "smb", shortName: "NAS", fullName: "NAS", host: "nas.home" };

const bill: Document = {
  id: "bill",
  title: "Electricity bill",
  docType: "receipt",
  pageCount: 2,
  createdAt: new Date("2026-12-01T13:02:00Z"),
  routeId: "paperless",
  firstPageFile: "page-bill",
};
const passport: Document = {
  id: "passport",
  title: "Passport",
  docType: "id",
  pageCount: 1,
  createdAt: new Date("2026-11-20T09:00:00Z"),
  routeId: null,
  firstPageFile: "page-passport",
};
const letter: Document = {
  id: "letter",
  title: "Bank letter",
  docType: "letter",
  pageCount: 1,
  createdAt: new Date("2026-11-14T09:00:00Z"),
  routeId: "nas",
  firstPageFile: null,
};

function deps(documents: Document[], routes: Route[] = [paperless, nas]) {
  return {
    documents: { list: async () => documents, findById: async () => null },
    routes: { list: async () => routes, findDefault: async () => null },
    utcOffsetAt: () => 60,
  };
}

const all = { docType: "all", query: "" } as const;

describe("listLibraryRows", () => {
  test("gives the title and the line with the page count and the day", async () => {
    const rows = await listLibraryRows(deps([bill, passport]), all);

    expect(rows.map((row) => [row.id, row.title, row.detail])).toEqual([
      ["bill", "Electricity bill", "2 pages · 1 Dec"],
      ["passport", "Passport", "1 page · 20 Nov"],
    ]);
  });

  test("tags a document with no route as phone only", async () => {
    const [row] = await listLibraryRows(deps([passport]), all);

    expect(row).toMatchObject({ routeTag: "Phone only", leftPhone: false });
  });

  test("tags a document with a route with the short name of the route", async () => {
    const rows = await listLibraryRows(deps([bill, letter]), all);

    expect(rows.map((row) => [row.routeTag, row.leftPhone])).toEqual([
      ["Phone → Paperless", true],
      ["Phone → NAS", true],
    ]);
  });

  test("does not say phone only for a document that went to a route that is gone", async () => {
    const [row] = await listLibraryRows(deps([bill], [nas]), all);

    expect(row).toMatchObject({ routeTag: "Phone → Removed route", leftPhone: true });
  });

  test("applies the filter and puts the newest document first", async () => {
    const rows = await listLibraryRows(deps([letter, passport, bill]), {
      docType: "all",
      query: "b",
    });

    expect(rows.map((row) => row.id)).toEqual(["bill", "letter"]);
  });

  test("gives the thumbnail of the first page, and no thumbnail for a document with no page", async () => {
    const rows = await listLibraryRows(deps([bill, letter]), all);

    expect(rows.map((row) => row.thumbnailFile)).toEqual(["page-bill.thumbnail", null]);
  });

  test("gives no rows when no document matches", async () => {
    expect(await listLibraryRows(deps([bill]), { docType: "id", query: "" })).toEqual([]);
  });
});
