// Projects, clips and finished videos, kept in this browser with IndexedDB.
import type { Board, Clip, Lyrics, Project, Style, Template, Variation, Word } from '../api'

export type SavedPart = {
  id: string
  name: string
  start: number
  end: number
  created_at?: number
}

export type TrimSnapshot = {
  lyrics?: Lyrics
  variations?: Variation[]
  active_variation?: number
}

export type StoredProject = Project & {
  created_at: string
  energy_curve: number[]
  detected: Pick<Project, 'bpm' | 'beats' | 'downbeats'>
  trim_snapshots?: Record<string, TrimSnapshot>
  saved_parts?: SavedPart[]
}
export type StoredClip = Clip & { added_at: string }
/** Everything needed to make a video again. */
export type Recipe = {
  draft: boolean
  trim: [number, number]
  plan: number[]
  words: Word[]
  hook: string
  look: Style['caption_styles'][number]
  style: Style
  downbeats: number[]
  shots: {
    clip: string
    start: number
    duration?: number
    speed?: number
    reverse?: boolean
    freeze?: boolean
    filter?: Style['video_filter']
    pan_x?: number
  }[]
}
export type StoredVideo = {
  id: string
  project: string
  number: number
  made_at: string
  file: Blob
  thumb: Blob
  recipe: Recipe
}
type StoredFile = { id: string; file: Blob }

type Stores = {
  projects: StoredProject
  clips: StoredClip
  boards: Board
  templates: Template
  videos: StoredVideo
  files: StoredFile
}
const NAMES: (keyof Stores)[] = ['projects', 'clips', 'boards', 'templates', 'videos', 'files']

let opening: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('beatcut', 1)
    request.onupgradeneeded = () => {
      for (const name of NAMES) {
        const store = request.result.createObjectStore(name, { keyPath: 'id' })
        if (name === 'videos') store.createIndex('project', 'project')
      }
    }
    request.onsuccess = () => {
      const db = request.result
      db.onclose = () => {
        if (opening) opening = null
      }
      db.onversionchange = () => {
        db.close()
        opening = null
      }
      resolve(db)
    }
    request.onerror = () => {
      opening = null
      reject(new Error("This browser won't let BeatCut save anything. Turn off private browsing and try again."))
    }
  })
  return opening
}

function failure(error: DOMException | null): Error {
  return error?.name === 'QuotaExceededError'
    ? new Error('This browser is out of storage space. Delete some clips or videos, or free up space on this device.')
    : new Error(`Saving failed: ${error?.message ?? 'unknown error'}`)
}

/** Run one request and wait until its changes are really saved. */
async function run<T>(name: keyof Stores, mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(name, mode)
    const request = ask(transaction.objectStore(name))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(failure(transaction.error))
  })
}

export const list = <K extends keyof Stores>(name: K) =>
  run<Stores[K][]>(name, 'readonly', (s) => s.getAll())
export const get = <K extends keyof Stores>(name: K, id: string) =>
  run<Stores[K] | undefined>(name, 'readonly', (s) => s.get(id))
export const put = <K extends keyof Stores>(name: K, item: Stores[K]) =>
  run(name, 'readwrite', (s) => s.put(item))
export const remove = (name: keyof Stores, id: string) => run(name, 'readwrite', (s) => s.delete(id))
export const videosOf = (project: string) =>
  run<StoredVideo[]>('videos', 'readonly', (s) => s.index('project').getAll(project))

/** Atomically read, transform, and write one project in a single transaction so concurrent saves never race. */
export async function modifyProject(
  id: string,
  mutate: (current: StoredProject) => Partial<StoredProject> | null,
): Promise<{ project: StoredProject; previous: StoredProject }> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('projects', 'readwrite')
    const projects = transaction.objectStore('projects')
    let previous: StoredProject
    let saved: StoredProject
    let customError: unknown = null
    const request = projects.get(id)
    request.onsuccess = () => {
      if (!request.result) {
        customError = new Error('Project not found.')
        transaction.abort()
        return
      }
      previous = request.result
      try {
        const changes = mutate(previous)
        saved = changes ? { ...previous, ...changes } : previous
        if (changes) projects.put(saved)
      } catch (err) {
        customError = err
        transaction.abort()
      }
    }
    transaction.oncomplete = () => resolve({ project: saved, previous })
    transaction.onabort = () => reject(customError ?? (transaction.error ? failure(transaction.error) : new Error('Project not found.')))
  })
}

/** Change some fields in one step, so two saves at once can't undo each other. */
export async function updateProject(id: string, changes: Partial<StoredProject>): Promise<StoredProject> {
  const { project } = await modifyProject(id, () => changes)
  return project
}
