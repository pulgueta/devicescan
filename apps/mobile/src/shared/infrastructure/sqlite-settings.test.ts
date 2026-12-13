import { beforeEach, describe, expect, test } from "bun:test";

import { migrate } from "@/shared/infrastructure/migrations";
import { bunSqlDatabase } from "@/shared/test-support/bun-sql-database";

import { sqliteSettingStore } from "./sqlite-settings";

describe("sqliteSettingStore", () => {
  let db: ReturnType<typeof bunSqlDatabase>;

  beforeEach(async () => {
    db = bunSqlDatabase();
    await migrate(db);
  });

  test("gives null for a key with no value", async () => {
    expect(await sqliteSettingStore(db).read("capture.auto")).toBeNull();
  });

  test("keeps a value, and a second write replaces it", async () => {
    const store = sqliteSettingStore(db);
    await store.write("capture.auto", "off");
    expect(await store.read("capture.auto")).toBe("off");
    await store.write("capture.auto", "on");
    expect(await store.read("capture.auto")).toBe("on");
    expect(await db.getAllAsync("SELECT key, value FROM settings", [])).toEqual([
      { key: "capture.auto", value: "on" },
    ]);
  });

  test("keeps the value for a new store on the same database (a new session)", async () => {
    await sqliteSettingStore(db).write("capture.auto", "off");
    expect(await sqliteSettingStore(db).read("capture.auto")).toBe("off");
  });

  test("keeps each key apart", async () => {
    const store = sqliteSettingStore(db);
    await store.write("a", "1");
    await store.write("b", "2");
    expect(await store.read("a")).toBe("1");
    expect(await store.read("b")).toBe("2");
  });
});
