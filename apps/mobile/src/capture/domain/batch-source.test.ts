import { describe, expect, test } from "bun:test";

import { batchSource } from "./batch-source";

describe("batchSource", () => {
  test("is import only when each page is an import", () => {
    expect(batchSource(["import", "import"])).toBe("import");
  });

  test("is camera when one page or more is from the camera", () => {
    expect(batchSource(["import", "camera", "import"])).toBe("camera");
    expect(batchSource(["camera"])).toBe("camera");
  });

  test("is camera for a batch with no page", () => {
    expect(batchSource([])).toBe("camera");
  });
});
