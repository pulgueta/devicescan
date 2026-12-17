import { describe, expect, test } from "bun:test";

import { pageJobs } from "./page-jobs";

/** A job that ends only when the test calls `end` or `fail`. These end each run of the job. */
function heldJob() {
  const runs: { resolve: (result: string) => void; reject: (error: Error) => void }[] = [];
  const calls: string[] = [];
  const job = () => {
    calls.push("job");
    return new Promise<string>((resolve, reject) => {
      runs.push({ resolve, reject });
    });
  };
  const end = (result: string) => {
    for (const run of runs) {
      calls.push(`work done: ${result}`);
      run.resolve(result);
    }
  };
  const fail = (error: Error) => {
    for (const run of runs) run.reject(error);
  };
  return { job, calls, end, fail };
}

describe("pageJobs", () => {
  test("runs one job at a time: a second start while a job runs does nothing", async () => {
    const jobs = pageJobs();
    const held = heldJob();
    const results: string[] = [];

    const first = jobs.start(held.job, (result) => results.push(result));
    const second = jobs.start(held.job, (result) => results.push(result));
    held.end("doc1");
    await Promise.all([first, second]);

    expect(held.calls).toEqual(["job", "work done: doc1"]);
    expect(results).toEqual(["doc1"]);
  });

  test("runs a second job after the first job ends", async () => {
    const jobs = pageJobs();
    const results: string[] = [];

    await jobs.start(
      async () => "doc1",
      (result) => results.push(result),
    );
    await jobs.start(
      async () => "doc2",
      (result) => results.push(result),
    );

    expect(results).toEqual(["doc1", "doc2"]);
  });

  test("does not give the result to the screen after the screen closed, but the job completes", async () => {
    const jobs = pageJobs();
    const held = heldJob();
    const opened: string[] = [];

    const running = jobs.start(held.job, (documentId) => opened.push(documentId));
    jobs.unmount();
    held.end("doc1");
    await running;

    expect(held.calls).toEqual(["job", "work done: doc1"]);
    expect(opened).toEqual([]);
    expect(jobs.isMounted()).toBe(false);
  });

  test("gives the result again when the screen is mounted again", async () => {
    // React in development mode mounts, unmounts and mounts a component again.
    const jobs = pageJobs();
    const opened: string[] = [];
    jobs.unmount();
    jobs.mount();

    await jobs.start(
      async () => "doc1",
      (documentId) => opened.push(documentId),
    );

    expect(opened).toEqual(["doc1"]);
  });

  test("permits the next start after a job failed", async () => {
    const jobs = pageJobs();
    const held = heldJob();
    const results: string[] = [];

    const failing = jobs.start(held.job, (result) => results.push(result));
    held.fail(new Error("The job failed."));

    expect(await failing.then(() => "no error", String)).toBe("Error: The job failed.");
    await jobs.start(
      async () => "doc2",
      (result) => results.push(result),
    );
    expect(results).toEqual(["doc2"]);
  });
});

test("a shutter request can check for a job before the next screen update", async () => {
  const jobs = pageJobs();
  const held = heldJob();
  const first = jobs.start(held.job, () => {});
  expect(jobs.isRunning()).toBe(true);
  held.end("page");
  await first;
  expect(jobs.isRunning()).toBe(false);
});
