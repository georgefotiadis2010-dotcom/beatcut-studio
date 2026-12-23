export type Section = { label: string; start: number; end: number }

export type Project = {
  id: string
  name: string
  duration_sec: number
  bpm: number
  beats: number[]
  downbeats: number[]
  sections: Section[]
  suggested_start: number
  tempo_factor: number
  trim_start: number | null
  trim_end: number | null
}

export type ProjectSummary = Pick<Project, 'id' | 'name'>

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, init)
  } catch {
    throw new Error("Can't reach the backend. Start it with ./dev.sh.")
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(
      typeof body?.detail === 'string' ? body.detail : `The backend returned an error (${res.status}).`,
    )
  }
  return res.json()
}

function put<T>(path: string, body: unknown): Promise<T> {
  return request(path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export const audioUrl = (id: string) => `/api/projects/${id}/audio`
export const listProjects = () => request<ProjectSummary[]>('/projects')
export const getProject = (id: string) => request<Project>(`/projects/${id}`)
export const saveTrim = (id: string, trim: { start: number; end: number }) =>
  put<Project>(`/projects/${id}/trim`, trim)
export const saveTempo = (id: string, factor: number) =>
  put<Project>(`/projects/${id}/tempo`, { factor })

export function uploadSong(file: File) {
  const body = new FormData()
  body.append('file', file)
  return request<Project>('/audio/upload', { method: 'POST', body })
}
