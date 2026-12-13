/** Runs a task after all earlier tasks of the same queue are complete, and gives its result. */
export type BatchQueue = <Result>(task: () => Promise<Result>) => Promise<Result>;

/**
 * The queue of the use cases that change the open batch: add a page, retake, rotate, delete and
 * move a page, save and discard. Each reads the draft and then writes. Without the queue, the steps
 * of two use cases can interleave: for example, a page job can make a new draft after a save. A
 * failed task does not stop the next task.
 */
export function batchQueue(): BatchQueue {
  let last: Promise<unknown> = Promise.resolve();
  return (task) => {
    const next = last.then(task);
    last = next.catch(() => undefined);
    return next;
  };
}
