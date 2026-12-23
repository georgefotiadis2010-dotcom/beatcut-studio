// Addresses for files kept in the browser. Each stays the same until its file changes.
const urls = new Map<string, string>()

export const blobUrl = (key: string) => urls.get(key) ?? ''

export function register(key: string, blob: Blob): string {
  if (!urls.has(key)) urls.set(key, URL.createObjectURL(blob))
  return urls.get(key)!
}

export function release(key: string) {
  const url = urls.get(key)
  if (url) URL.revokeObjectURL(url)
  urls.delete(key)
}
