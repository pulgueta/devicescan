import { describe, expect, test } from "bun:test";

import { batchQueue } from "./batch-queue";

const failure = (promise: Promise<unknown>) => promise.then(() => "no error", String);

describe("batchQueue", () => {
  test("starts a task only after the task before it is complete", async () => {
    const run = batchQueue();
    const steps: string[] = [];
    const held = Promise.withResolvers<void>();

    const first = run(async () => {
      steps.push("first starts");
      await held.promise;
      steps.push("first ends");
      return 1;
    });
    const second = run(async () => {
      steps.push("second starts");
      return 2;
    });
    await Promise.resolve();
    held.resolve();

    expect(await Promise.all([first, second])).toEqual([1, 2]);
    expect(steps).toEqual(["first starts", "first ends", "second starts"]);
  });

  test("gives the error of a task to its caller, and the next task runs", async () => {
    const run = batchQueue();

    const failed = run(async () => {
      throw new Error("The task failed.");
    });
    const next = run(async () => "next");

    expect(await failure(failed)).toBe("Error: The task failed.");
    expect(await next).toBe("next");
  });
});
