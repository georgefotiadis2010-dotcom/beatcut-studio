// Projects, clips and finished videos, kept in this browser with IndexedDB.
import type { Board, Clip, Project, Style, Template, Word } from '../api'

export type StoredProject = Project & {
  created_at: string
  energy_curve: number[]
  detected: Pick<Project, 'bpm' | 'beats' | 'downbeats'>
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
    request.onsuccess = () => resolve(request.result)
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

/** Change some fields in one step, so two saves at once can't undo each other. */
export async function updateProject(id: string, changes: Partial<StoredProject>): Promise<StoredProject> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('projects', 'readwrite')
    const projects = transaction.objectStore('projects')
    let saved: StoredProject
    const request = projects.get(id)
    request.onsuccess = () => {
      if (!request.result) return transaction.abort()
      saved = { ...request.result, ...changes }
      projects.put(saved)
    }
    transaction.oncomplete = () => resolve(saved)
    transaction.onabort = () => reject(transaction.error ? failure(transaction.error) : new Error('Project not found.'))
  })
}
