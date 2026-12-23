import { Clapperboard, Pencil, Scissors, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  deleteProject,
  exportPreviews,
  getProject,
  listProjects,
  renameProject,
  revealRender,
  saveExcludedClips,
  saveStyle,
  saveTempo,
  saveTrim,
  startRender,
  swapShot,
  coverUrl,
  IN_BROWSER,
  uploadCover,
  uploadSong,
  type Project,
  type ProjectSummary,
  type CaptionStyle,
  type Style,
} from './api'
import FileDrop from './components/FileDrop'
import FootageTab from './components/FootageTab'
import LyricsTab from './components/LyricsTab'
import StylePreview from './components/StylePreview'
import StyleTab from './components/StyleTab'
import TrimEditor from './components/TrimEditor'
import VideoStage from './components/VideoStage'
import { windowAt, type Trim } from './trim'
import { useRender } from './useRender'

// Video is only a tab on phones; wider screens always show it.
const TABS = ['Audio', 'Lyrics', 'Footage', 'Style & Hook', 'Video'] as const
const isPhone = () => window.matchMedia('(width < 48rem)').matches
const LAST_PROJECT = 'beatcut.project'

export default function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Audio')
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [project, setProject] = useState<Project | null>(null)
  const [trim, setTrim] = useState<Trim | null>(null)
  const [style, setStyle] = useState<Style | null>(null)
  // Which hook the style preview shows: the one last clicked into.
  const [hookIndex, setHookIndex] = useState(0)
  const [look, setLook] = useState<CaptionStyle>('bold')
  const unsaved = useRef<{ id: string; style: Style } | null>(null)
  const saving = useRef(false)
  const [excluded, setExcluded] = useState<string[]>([])
  // The Style tab shows its preview until videos are generated from it.
  const [previewing, setPreviewing] = useState(true)
  const render = useRender(project?.id ?? null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  function changeTrim(id: string, next: Trim) {
    setTrim(next)
    saveTrim(id, next).then(() => setError(null), fail)
  }

  // Typing and sliders change quickly, so send one save at a time, always the latest.
  async function changeStyle(id: string, next: Style) {
    setStyle(next)
    unsaved.current = { id, style: next }
    if (saving.current) return
    saving.current = true
    while (unsaved.current) {
      const save = unsaved.current
      unsaved.current = null
      await saveStyle(save.id, save.style).then(() => setError(null), fail)
    }
    saving.current = false
  }

  function changeExcluded(id: string, ids: string[]) {
    setExcluded(ids)
    saveExcludedClips(id, ids).then(() => setError(null), fail)
  }

  async function generate(draft: boolean) {
    setPreviewing(false)
    if (isPhone()) setTab('Video')
    // Let a style change that's still saving finish, so the videos include it.
    while (saving.current) await new Promise((resolve) => setTimeout(resolve, 50))
    await render.run((id) => startRender(id, draft))
  }

  function open(next: Project) {
    localStorage.setItem(LAST_PROJECT, next.id)
    setProject(next)
    setStyle(next.style)
    setHookIndex(0)
    setLook(next.style.caption_styles[0])
    setExcluded(next.excluded_clips ?? [])
    if (next.trim_start !== null && next.trim_end !== null) {
      setTrim({ start: next.trim_start, end: next.trim_end })
    } else {
      changeTrim(next.id, windowAt(next, next.suggested_start, 30))
    }
  }

  useEffect(() => {
    listProjects()
      .then(async (list) => {
        setProjects(list)
        const last = localStorage.getItem(LAST_PROJECT)
        const pick = list.find((p) => p.id === last) ?? list[0]
        if (pick) open(await getProject(pick.id))
      })
      .catch(fail)
  }, [])

  async function upload(file: File) {
    setUploading(true)
    setError(null)
    try {
      const created = await uploadSong(file)
      setProjects((list) => [{ id: created.id, name: created.name }, ...list])
      open(created)
    } catch (e) {
      fail(e)
    } finally {
      setUploading(false)
    }
  }

  async function rename() {
    const name = project && window.prompt('Rename this song', project.name)?.trim()
    if (!project || !name) return
    try {
      await renameProject(project.id, name)
      setProjects((list) => list.map((p) => (p.id === project.id ? { ...p, name } : p)))
      setProject((now) => (now?.id === project.id ? { ...now, name } : now))
    } catch (e) {
      fail(e)
    }
  }

  async function remove() {
    if (!project) return
    if (!window.confirm(`Delete "${project.name}" and all its videos? Your footage stays. This can't be undone.`)) return
    try {
      await deleteProject(project.id)
      const rest = projects.filter((p) => p.id !== project.id)
      setProjects(rest)
      if (rest[0]) open(await getProject(rest[0].id))
      else {
        setProject(null)
        setTrim(null)
        setStyle(null)
      }
    } catch (e) {
      fail(e)
    }
  }

  async function changeTempo(factor: number) {
    if (!project || !trim) return
    try {
      const next = await saveTempo(project.id, factor)
      setProject(next)
      // The beat grid moved, so line the trim up with it again.
      changeTrim(next.id, windowAt(next, trim.start, trim.end - trim.start))
    } catch (e) {
      fail(e)
    }
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel px-4 py-2">
        <div className="flex items-center gap-2 font-semibold whitespace-nowrap">
          <Scissors size={18} className="text-accent" aria-hidden />
          BeatCut Studio
        </div>
        {projects.length > 0 && (
          <select
            aria-label="Project"
            className="w-40 truncate md:w-56 rounded-md border border-line bg-bg px-2 py-1.5 text-sm"
            value={project?.id ?? ''}
            onChange={(e) => getProject(e.target.value).then(open).catch(fail)}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        {project && (
          <div className="-ml-2 flex">
            <button aria-label="Rename song" onClick={rename} className="rounded p-2 text-zinc-400 hover:text-ink">
              <Pencil size={15} aria-hidden />
            </button>
            <button aria-label="Delete song" onClick={remove} className="rounded p-2 text-zinc-400 hover:text-red-300">
              <Trash2 size={15} aria-hidden />
            </button>
          </div>
        )}
        <button
          disabled={!project || render.running}
          onClick={() => generate(true)}
          title="Small, fast versions to check before exporting"
          className="ml-auto rounded-md border border-line px-4 py-2 text-sm whitespace-nowrap hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Quick preview
        </button>
        <button
          disabled={!project || render.running}
          onClick={() => generate(false)}
          className="flex items-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-medium whitespace-nowrap text-bg hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Clapperboard size={16} aria-hidden />
          {render.running
            ? 'Generating…'
            : style && style.variant_count > 1
              ? `Generate ${style.variant_count} videos`
              : 'Generate video'}
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside
          className={`flex min-h-0 flex-col border-line bg-panel md:w-[340px] md:flex-none md:border-r ${
            tab === 'Video' ? '' : 'flex-1'
          }`}
        >
          <div role="tablist" className="flex shrink-0 overflow-x-auto border-b border-line text-sm">
            {TABS.map((name) => (
              <button
                key={name}
                role="tab"
                aria-selected={tab === name}
                onClick={() => {
                  setTab(name)
                  setPreviewing(true)
                }}
                className={`flex-1 border-b-2 px-2 py-3 whitespace-nowrap ${name === 'Video' ? 'md:hidden' : ''} ${
                  tab === name ? 'border-accent' : 'border-transparent text-zinc-400 hover:text-ink'
                }`}
              >
                {name}
              </button>
            ))}
          </div>
          <div className={`min-h-0 flex-1 overflow-y-auto p-4 ${tab === 'Video' ? 'hidden md:block' : ''}`}>
            {error && (
              <p role="alert" className="mb-4 rounded-md bg-red-500/15 px-3 py-2 text-sm text-red-300">
                {error}
              </p>
            )}
            {/* Tabs stay mounted so playback and transcription carry on when you switch. */}
            <div role="tabpanel" hidden={tab !== 'Audio'} className="space-y-6">
              {project && trim && (
                <TrimEditor
                  key={project.id}
                  project={project}
                  trim={trim}
                  onTrim={(next) => changeTrim(project.id, next)}
                  onTempo={changeTempo}
                />
              )}
              <FileDrop
                accept=".mp3,.wav,.m4a"
                label={project ? 'Drop another song' : 'Drop a song or click to browse'}
                hint="MP3, WAV or M4A"
                busy={uploading ? 'Finding the beat…' : null}
                compact={project !== null}
                onFiles={([file]) => upload(file)}
              />
              {IN_BROWSER && (
                <p className="text-xs text-zinc-400">
                  Everything stays in this browser on this device. Your songs and clips are never uploaded, so download the
                  videos you want to keep.{' '}
                  <a href="licenses.txt" target="_blank" className="underline hover:text-ink">
                    Open-source credits
                  </a>
                </p>
              )}
            </div>
            <div role="tabpanel" hidden={tab !== 'Lyrics'}>
              {project && trim ? (
                <LyricsTab key={project.id} project={project} trim={trim} />
              ) : (
                <p className="py-12 text-center text-sm text-zinc-400">Add a song in the Audio tab first.</p>
              )}
            </div>
            <div role="tabpanel" hidden={tab !== 'Footage'}>
              <FootageTab
                active={tab === 'Footage'}
                excluded={project && excluded}
                onExcluded={(ids) => project && changeExcluded(project.id, ids)}
              />
            </div>
            <div role="tabpanel" hidden={tab !== 'Style & Hook'}>
              {project && style ? (
                <StyleTab
                  cover={project.cover ? coverUrl(project.id, project.cover) : null}
                  onCover={(file) =>
                    uploadCover(project.id, file).then(({ cover }) => {
                      setError(null)
                      setProject((now) => (now?.id === project.id ? { ...now, cover } : now))
                    }, fail)
                  }
                  style={style} onHookShown={setHookIndex} onLookShown={setLook} onChange={(next) => changeStyle(project.id, next)} />
              ) : (
                <p className="py-12 text-center text-sm text-zinc-400">Add a song in the Audio tab first.</p>
              )}
            </div>
          </div>
        </aside>

        <main
          className={`min-w-0 items-center justify-center p-3 md:flex md:h-auto md:flex-1 md:p-6 ${
            tab === 'Video'
              ? 'flex min-h-0 flex-1'
              : tab === 'Style & Hook'
                ? 'order-first flex h-[36dvh] shrink-0 md:order-none'
                : 'hidden'
          }`}
        >
          {project && style ? (
            tab === 'Style & Hook' && previewing ? (
              <StylePreview style={style} look={look} hook={[style.hook_text, ...style.more_hooks][hookIndex] ?? ''} bpm={project.bpm} />
            ) : (
              <VideoStage
                key={project.id}
                status={render.status}
                running={render.running}
                error={render.error}
                count={style.variant_count}
                projectName={project.name}
                projectId={project.id}
                onGenerate={() => generate(false)}
                onPreview={() => generate(true)}
                onExport={(numbers) => render.run((id) => exportPreviews(id, numbers))}
                onSwap={(number, shot, clip) => render.run((id) => swapShot(id, number, shot, clip))}
                onCancel={render.cancel}
                onReveal={(number) => revealRender(project.id, number).catch(fail)}
              />
            )
          ) : (
            <div className="flex aspect-[9/16] h-full max-h-[720px] items-center justify-center rounded-xl border border-line bg-black px-6 text-center text-sm text-zinc-400">
              Add a song to get started
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
