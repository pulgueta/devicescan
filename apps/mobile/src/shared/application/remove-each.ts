/** Runs each clean-up step, also when a step fails. A clean-up failure must not hide the first error. */
export async function removeEach(names: Iterable<string>, remove: (name: string) => Promise<void>) {
  for (const name of names) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- Remove one file at a time.
      await remove(name);
    } catch {
      // A failure must not stop the removal of the other files.
    }
  }
}
