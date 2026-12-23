import { useCallback, useEffect, useState } from 'react'
import { cancelRender, getRender, type RenderStatus } from './api'

const POLL_MS = 700

/** A project's finished videos and the progress of any being made. */
export function useRender(projectId: string | null) {
  const [status, setStatus] = useState<RenderStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const running = status?.state === 'running'

  useEffect(() => {
    setStatus(null)
    setError(null)
    if (!projectId) return
    let current = true
    getRender(projectId).then(
      (next) => current && setStatus(next),
      (e: Error) => current && setError(e.message),
    )
    return () => {
      current = false
    }
  }, [projectId])

  useEffect(() => {
    if (!running || !projectId) return
    let current = true
    const timer = setInterval(() => {
      getRender(projectId).then(
        (next) => {
          if (!current) return
          setStatus(next)
          setError(next.state === 'idle' ? 'The app restarted before your videos were finished. Generate them again.' : null)
        },
        (e: Error) => current && setError(e.message),
      )
    }, POLL_MS)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [running, projectId])

  /** Start making videos with one of the render calls from the API. */
  const run = useCallback(async (request: (id: string) => Promise<RenderStatus>) => {
    if (!projectId) return
    setError(null)
    try {
      setStatus(await request(projectId))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [projectId])

  const cancel = useCallback(() => {
    if (projectId) cancelRender(projectId).catch((e: Error) => setError(e.message))
  }, [projectId])

  return { status, running, cancel, error: error ?? status?.error ?? null, run }
}
