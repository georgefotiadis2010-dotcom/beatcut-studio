/** Each deploy replaces the lazily loaded files, so a tab opened before it can no longer fetch them. */
export async function lazy<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch {
    throw new Error('BeatCut was updated since this page was opened. Reload the page and try again.')
  }
}
