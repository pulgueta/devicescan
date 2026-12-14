import { describe, expect, test } from "bun:test";

import type { Route } from "../domain/route";
import { getScanDestinationLine } from "./destination-line";

const paperless: Route = {
  id: "paperless",
  kind: "paperless",
  shortName: "Paperless",
  fullName: "Paperless-ngx",
  host: "paperless.home",
};

function routes(defaultRoute: Route | null) {
  return { list: async () => [], findDefault: async () => defaultRoute };
}

describe("getScanDestinationLine", () => {
  test("names the route that a new scan goes to", async () => {
    expect(await getScanDestinationLine(routes(paperless))).toEqual({
      lead: "Goes to",
      emphasis: "your Paperless-ngx",
    });
  });

  test("does not show a destination when the library fails to open", async () => {
    const unavailable = {
      findDefault: async () => {
        throw new Error("The library did not open.");
      },
    };
    expect(await getScanDestinationLine(unavailable)).toBeUndefined();
  });

  test("says that the scan stays on the phone when there is no route", async () => {
    expect(await getScanDestinationLine(routes(null))).toEqual({
      lead: "Stays on",
      emphasis: "this phone",
    });
  });
});
