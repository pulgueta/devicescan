import { describe, expect, test } from "bun:test";

import type { Document } from "../domain/document";
import type { DocumentEvent } from "../domain/document-event";
import type { Page } from "../domain/page";
import { getDocumentDetail } from "./document-detail";

const bill: Document = {
  id: "bill",
  title: "Electricity bill",
  docType: "receipt",
  pageCount: 2,
  createdAt: new Date("2026-12-01T13:02:00Z"),
  routeId: "paperless",
  firstPageFile: null,
};

const captured: DocumentEvent = {
  kind: "captured",
  documentId: "bill",
  occurredAt: new Date("2026-12-01T13:02:00Z"),
  pageCount: 2,
  source: "camera",
};
const processed: DocumentEvent = {
  kind: "processed",
  documentId: "bill",
  occurredAt: new Date("2026-12-01T13:02:20Z"),
  shadowsRemoved: true,
  wordsFound: 412,
};
const encrypted: DocumentEvent = {
  kind: "encrypted",
  documentId: "bill",
  occurredAt: new Date("2026-12-01T13:02:40Z"),
};
const exported: DocumentEvent = {
  kind: "exported",
  documentId: "bill",
  occurredAt: new Date("2026-12-01T13:03:00Z"),
  routeId: "paperless",
  routeName: "Paperless-ngx",
  host: "paperless.home",
};

const shared = { ...exported, routeId: "share-sheet", routeName: "share sheet", host: "" };
const saved = { ...exported, routeId: "folder", routeName: "folder", host: "" };

function deps(events: DocumentEvent[], document: Document | null = bill, pages: Page[] = []) {
  return {
    documents: {
      list: async () => [],
      findById: async () => document,
      pagesOf: async (id: string) => (id === document?.id ? pages : []),
    },
    events: { eventsFor: async () => events },
    utcOffsetAt: () => 60,
    now: () => new Date("2026-12-09T10:00:00Z"),
  };
}

describe("getDocumentDetail", () => {
  test("gives nothing for a document that is not on the phone", async () => {
    expect(await getDocumentDetail(deps([], null), "unknown")).toBeNull();
  });

  test("gives the title and the position of the first page", async () => {
    const detail = await getDocumentDetail(deps([]), "bill");

    expect(detail).toMatchObject({ title: "Electricity bill", pagePosition: "1 of 2" });
  });

  test("gives the image file of the first page, or null when the document has no page", async () => {
    const withPage = { ...bill, firstPageFile: "page-1" };

    expect((await getDocumentDetail(deps([], withPage), "bill"))?.pageFile).toBe("page-1");
    expect((await getDocumentDetail(deps([]), "bill"))?.pageFile).toBeNull();
  });

  test("gives each page in document order with its thumbnail and edit settings", async () => {
    const first: Page = {
      id: "b",
      imageFile: "front",
      originalFile: "photo",
      noOutlineFound: true,
      filter: "colour",
      filterIntensity: 0.6,
      rotation: 90,
      removeShadows: false,
      width: 200,
      height: 300,
      cropQuad: {
        topLeft: { x: 0, y: 0 },
        topRight: { x: 300, y: 0 },
        bottomRight: { x: 300, y: 200 },
        bottomLeft: { x: 0, y: 200 },
      },
    };
    const { noOutlineFound: _mark, ...second } = first;
    const detail = await getDocumentDetail(
      deps([], bill, [
        first,
        {
          ...second,
          id: "a",
          imageFile: "back",
          originalFile: null,
          filter: "auto",
          filterIntensity: 1,
          rotation: 0,
        },
      ]),
      "bill",
    );
    expect(detail?.pages).toEqual([
      {
        id: "b",
        imageFile: "front",
        thumbnailFile: "front.thumbnail",
        filter: "colour",
        filterIntensity: 0.6,
        rotation: 90,
        hasOriginal: true,
        noOutlineFound: true,
      },
      {
        id: "a",
        imageFile: "back",
        thumbnailFile: "back.thumbnail",
        filter: "auto",
        filterIntensity: 1,
        rotation: 0,
        hasOriginal: false,
        noOutlineFound: false,
      },
    ]);
  });

  test("writes the routing slip of the sample document", async () => {
    const detail = await getDocumentDetail(
      deps([captured, processed, encrypted, exported]),
      "bill",
    );

    expect(detail?.steps).toEqual([
      { position: 1, title: "Captured", detail: "2 pages · 1 Dec, 14:02", leavesPhone: false },
      {
        position: 2,
        title: "Cleaned and read on this phone",
        detail: "Shadows removed · 412 words found",
        leavesPhone: false,
      },
      {
        position: 3,
        title: "Encrypted on this phone",
        detail: "The key stays on this phone",
        leavesPhone: false,
      },
      {
        position: 4,
        title: "Sent to your Paperless-ngx",
        detail: "paperless.home · 14:03",
        leavesPhone: true,
      },
    ]);
  });

  test("shows only the time for the share sheet and the folder", async () => {
    const detail = await getDocumentDetail(deps([shared, saved]), "bill");

    expect(detail?.steps).toEqual([
      { position: 1, title: "Shared through the share sheet", detail: "14:03", leavesPhone: true },
      {
        position: 2,
        title: "Saved to a folder that you picked",
        detail: "14:03",
        leavesPhone: true,
      },
    ]);
  });

  test("shows the day of a host export after a step that shows only the time", async () => {
    const detail = await getDocumentDetail(deps([saved, exported]), "bill");

    expect(detail?.steps.at(-1)?.detail).toBe("paperless.home · 1 Dec, 14:03");
  });

  test("puts the steps in time order when the log is not in order", async () => {
    const detail = await getDocumentDetail(deps([exported, captured]), "bill");

    expect(detail?.steps.map((step) => step.title)).toEqual([
      "Captured",
      "Sent to your Paperless-ngx",
    ]);
  });

  test("has no step that leaves the phone for a document with no export", async () => {
    const detail = await getDocumentDetail(deps([captured, processed, encrypted]), "bill");

    expect(detail?.steps.map((step) => step.leavesPhone)).toEqual([false, false, false]);
  });

  test("has no steps for a document with an empty log", async () => {
    expect((await getDocumentDetail(deps([]), "bill"))?.steps).toEqual([]);
  });

  test("gives the day of an export that is not on the day of the step before it", async () => {
    const nextDay = { ...exported, occurredAt: new Date("2026-12-02T08:10:00Z") };
    const detail = await getDocumentDetail(deps([captured, nextDay]), "bill");

    expect(detail?.steps.at(-1)?.detail).toBe("paperless.home · 2 Dec, 09:10");
  });

  test("gives the day of an export that is not on the day of the last step that shows a day", async () => {
    const lateCapture = { ...captured, occurredAt: new Date("2026-12-01T22:59:00Z") };
    const afterMidnight = { ...processed, occurredAt: new Date("2026-12-01T23:00:30Z") };
    const nextDay = { ...exported, occurredAt: new Date("2026-12-01T23:01:00Z") };
    const detail = await getDocumentDetail(deps([lateCapture, afterMidnight, nextDay]), "bill");

    expect(detail?.steps.at(-1)?.detail).toBe("paperless.home · 2 Dec, 00:01");
  });

  test("adds the year to a step that is not in the current year", async () => {
    const nextYear = { ...deps([captured, exported]), now: () => new Date("2027-01-05T10:00:00Z") };
    const detail = await getDocumentDetail(nextYear, "bill");

    expect(detail?.steps.map((step) => step.detail)).toEqual([
      "2 pages · 1 Dec 2026, 14:02",
      "paperless.home · 14:03",
    ]);
  });

  test("says that a scan with no export did not leave the phone", async () => {
    const detail = await getDocumentDetail(deps([captured, processed, encrypted]), "bill");

    expect(detail?.closingLine).toBe("This scan did not leave this phone.");
  });

  test("says that the app sent an exported scan only to its routes", async () => {
    const detail = await getDocumentDetail(deps([captured, exported]), "bill");

    expect(detail?.closingLine).toBe("The app sent this scan only to the routes above.");
  });

  const shareLine =
    "The app gave this scan to the share sheet. It does not know where the scan went after that.";
  const folderLine =
    "The app saved this scan to a folder that you picked. It does not know if that folder is on this phone.";
  const otherLine = "The app sent this scan only to the routes above.";

  test.each([
    { name: "share", events: [shared, shared], line: shareLine },
    { name: "folder", events: [saved, saved], line: folderLine },
    { name: "share and folder", events: [saved, shared], line: `${shareLine} ${folderLine}` },
    { name: "share and host", events: [exported, shared], line: `${shareLine} ${otherLine}` },
    { name: "folder and host", events: [exported, saved], line: `${folderLine} ${otherLine}` },
    {
      name: "all routes",
      events: [exported, saved, shared, exported],
      line: `${shareLine} ${folderLine} ${otherLine}`,
    },
  ])("gives one closing statement for each type of export: $name", async ({ events, line }) => {
    const detail = await getDocumentDetail(deps([captured, ...events]), "bill");

    expect(detail?.closingLine).toBe(line);
  });

  test("gives the word count only when no shadows were removed", async () => {
    const plain = { ...processed, shadowsRemoved: false, wordsFound: 1 };
    const detail = await getDocumentDetail(deps([plain]), "bill");

    expect(detail?.steps[0]?.detail).toBe("1 word found");
  });

  test("says Imported for a photo from the photo library", async () => {
    const imported = { ...captured, source: "import" as const };
    const detail = await getDocumentDetail(deps([imported]), "bill");

    expect(detail?.steps[0]).toMatchObject({ title: "Imported", detail: "2 pages · 1 Dec, 14:02" });
  });

  test("does not say that the text was read when the event has no word count", async () => {
    const { wordsFound: _wordsFound, ...cleaned } = { ...processed, shadowsRemoved: false };
    const detail = await getDocumentDetail(deps([cleaned]), "bill");

    expect(detail?.steps[0]).toMatchObject({ title: "Cleaned on this phone", detail: "14:02" });
  });

  test("gives only the shadow removal when the event has no word count", async () => {
    const { wordsFound: _wordsFound, ...cleaned } = processed;
    const detail = await getDocumentDetail(deps([cleaned]), "bill");

    expect(detail?.steps[0]).toMatchObject({
      title: "Cleaned on this phone",
      detail: "Shadows removed",
    });
  });
});
