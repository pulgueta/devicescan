import { describe, expect, mock, setSystemTime, test } from "bun:test";

// The composition root imports native modules that do not load in Bun. These tests do not use them.
const notInBun = () => {
  throw new Error("This native module is not available in Bun.");
};
void mock.module("expo-crypto", () => ({ getRandomBytesAsync: notInBun }));
void mock.module("expo-file-system", () => ({
  Directory: notInBun,
  File: notInBun,
  FileMode: {},
  Paths: {},
}));
void mock.module("image-pipeline", () => ({ getImagePipeline: notInBun }));
void mock.module("react-native-quick-crypto", () => ({ default: {} }));
void mock.module("expo-secure-store", () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItemAsync: notInBun,
  setItemAsync: notInBun,
}));
void mock.module("expo-sqlite", () => ({
  defaultDatabaseDirectory: "",
  deleteDatabaseAsync: notInBun,
  openDatabaseAsync: notInBun,
}));
const { getDocument, getScanDestination, listRows } = await import("./composition-root");

// The sample data is from 2026. A fixed clock keeps the year out of the dates.
setSystemTime(new Date("2026-12-09T10:00:00Z"));

describe("the app with the sample data", () => {
  test("shows the library of the design definition", async () => {
    const rows = await listRows({ docType: "all", query: "" });

    expect(rows.map((row) => [row.title, row.detail, row.routeTag, row.leftPhone])).toEqual([
      ["Electricity bill", "2 pages · 1 Dec", "Phone → Paperless", true],
      ["Rent contract 2026", "6 pages · 28 Nov", "Phone only", false],
      ["Pharmacy receipt", "1 page · 27 Nov", "Phone → Paperless", true],
      ["Passport", "2 pages · 20 Nov", "Phone only", false],
      ["Bank letter", "1 page · 14 Nov", "Phone → NAS", true],
      ["Car insurance", "3 pages · 9 Nov", "Phone only", false],
    ]);
  });

  test("filters the library by type and by title", async () => {
    const receipts = await listRows({ docType: "receipt", query: "" });
    const letters = await listRows({ docType: "letter", query: "bank" });

    expect(receipts.map((row) => row.title)).toEqual(["Electricity bill", "Pharmacy receipt"]);
    expect(letters.map((row) => row.title)).toEqual(["Bank letter"]);
  });

  test("shows the routing slip of the design definition for the electricity bill", async () => {
    const [bill] = await listRows({ docType: "all", query: "electricity" });
    const detail = await getDocument(bill?.id ?? "");

    expect(detail).toEqual({
      title: "Electricity bill",
      pagePosition: "1 of 2",
      steps: [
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
          detail: "Only your passcode opens it",
          leavesPhone: false,
        },
        {
          position: 4,
          title: "Sent to your Paperless-ngx",
          detail: "paperless.home · 14:03",
          leavesPhone: true,
        },
      ],
      closingLine: "The app sent this scan only to the routes above.",
    });
  });

  test("keeps all steps of a phone-only document on the phone", async () => {
    const [passport] = await listRows({ docType: "id", query: "" });
    const detail = await getDocument(passport?.id ?? "");

    expect(detail?.steps.map((step) => step.leavesPhone)).toEqual([false, false, false]);
    expect(detail?.closingLine).toBe("This scan did not leave this phone.");
  });

  test("gives nothing for an unknown document", async () => {
    expect(await getDocument("unknown")).toBeNull();
  });

  test("sends a new scan to Paperless-ngx", async () => {
    expect(await getScanDestination()).toEqual({ lead: "Goes to", emphasis: "your Paperless-ngx" });
  });
});
