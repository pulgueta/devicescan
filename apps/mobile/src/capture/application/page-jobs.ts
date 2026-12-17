/**
 * The rules of the page jobs of the scan screen (an import or a camera capture):
 * - One job runs at a time. A start while a job runs does nothing. Thus the camera clean-up after a
 *   failed capture never runs while a capture of the same screen writes a photo.
 * - The result goes to the screen (for example to open the new document) only while the screen is
 *   mounted. When the person leaves the screen during a job, the job completes, but the screen does
 *   not get the result.
 */
export function pageJobs() {
  let isRunning = false;
  let isMounted = true;

  return {
    mount: () => {
      isMounted = true;
    },
    unmount: () => {
      isMounted = false;
    },
    isMounted: () => isMounted,
    isRunning: () => isRunning,
    /**
     * Runs `job`, then gives its result to `onResult` when the screen is mounted. Does nothing when
     * a job runs. When `job` fails, the error goes to the caller and the next start can run.
     */
    start: async <Result>(job: () => Promise<Result>, onResult: (result: Result) => void) => {
      if (isRunning) return;
      isRunning = true;
      try {
        const result = await job();
        if (isMounted) onResult(result);
      } finally {
        isRunning = false;
      }
    },
  };
}
