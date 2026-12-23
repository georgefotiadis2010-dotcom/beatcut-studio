import { ChevronLeft, ChevronRight, Pause, Play, Zap } from 'lucide-react'
import { audioUrl, type Project } from '../api'
import { formatTime, moveEdge, shiftBars, windowAt, type Trim } from '../trim'
import { useLoopPlayer } from '../useLoopPlayer'
import Waveform from './Waveform'

const LENGTHS = [15, 30, 60]
const SECTION_COLORS: Record<string, string> = {
  Intro: 'bg-zinc-600',
  Verse: 'bg-sky-700',
  'Chorus/Drop': 'bg-accent',
}
const BUTTON =
  'flex items-center justify-center gap-1.5 rounded-md border border-line px-3 py-2 text-sm hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40'

type Props = {
  project: Project
  trim: Trim
  onTrim: (trim: Trim) => void
  onTempo: (factor: number) => void
}

export default function TrimEditor({ project, trim, onTrim, onTempo }: Props) {
  const { buffer, error, playing, toggle, position } = useLoopPlayer(audioUrl(project.id), trim)
  const length = trim.end - trim.start
  const beat = 60 / project.bpm

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate font-medium" title={project.name}>
          {project.name}
        </h2>
        <span className="rounded-md bg-accent/15 px-2 py-1 text-sm font-medium whitespace-nowrap text-accent">
          {project.bpm} BPM
        </span>
        <div className="flex rounded-md border border-line text-sm">
          <button
            className="px-2 py-1 hover:bg-white/5 disabled:opacity-40"
            disabled={project.tempo_factor <= 0.5}
            onClick={() => onTempo(project.tempo_factor / 2)}
            aria-label="Halve the tempo"
          >
            ÷2
          </button>
          <button
            className="border-l border-line px-2 py-1 hover:bg-white/5 disabled:opacity-40"
            disabled={project.tempo_factor >= 2}
            onClick={() => onTempo(project.tempo_factor * 2)}
            aria-label="Double the tempo"
          >
            ×2
          </button>
        </div>
      </div>

      <div>
        {buffer ? (
          <Waveform
            buffer={buffer}
            trim={trim}
            playing={playing}
            position={position}
            onChange={(next, edge) =>
              onTrim(
                edge
                  ? moveEdge(project, trim, edge, next[edge])
                  : windowAt(project, next.start, length),
              )
            }
          />
        ) : (
          <p className="flex h-22 items-center justify-center text-sm text-zinc-400">
            {error ? "This song's audio couldn't be loaded." : 'Loading waveform…'}
          </p>
        )}
        <div className="mt-1 flex h-1.5 gap-px overflow-hidden rounded-full" aria-hidden>
          {project.sections.map((s) => (
            <div
              key={s.start}
              title={`${s.label} ${formatTime(s.start)}–${formatTime(s.end)}`}
              className={SECTION_COLORS[s.label]}
              style={{ flex: `${s.end - s.start} 1 0` }}
            />
          ))}
        </div>
        <ul className="mt-2 flex gap-3 text-xs text-zinc-400">
          {[...new Set(project.sections.map((s) => s.label))].map((label) => (
            <li key={label} className="flex items-center gap-1.5">
              <span className={`size-2 rounded-full ${SECTION_COLORS[label]}`} />
              {label}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex items-center justify-between text-sm tabular-nums">
        <button className={BUTTON} onClick={() => onTrim(shiftBars(project, trim, -1))} aria-label="Move back one bar">
          <ChevronLeft size={16} aria-hidden />
        </button>
        <span>
          {formatTime(trim.start)} – {formatTime(trim.end)}
          <span className="ml-2 text-zinc-400">{length.toFixed(1)}s</span>
        </span>
        <button className={BUTTON} onClick={() => onTrim(shiftBars(project, trim, 1))} aria-label="Move forward one bar">
          <ChevronRight size={16} aria-hidden />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {LENGTHS.map((seconds) => {
          const active = Math.abs(length - seconds) <= beat / 2 + 0.05
          return (
            <button
              key={seconds}
              aria-pressed={active}
              disabled={project.duration_sec < seconds}
              className={`${BUTTON} ${active ? 'border-accent text-accent' : ''}`}
              onClick={() => onTrim(windowAt(project, trim.start, seconds))}
            >
              {seconds}s
            </button>
          )
        })}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button className={BUTTON} onClick={() => onTrim(windowAt(project, project.suggested_start, length))}>
          <Zap size={16} aria-hidden />
          Snap to Drop
        </button>
        <button
          className="flex items-center justify-center gap-1.5 rounded-md bg-ink px-3 py-2 text-sm font-medium text-bg hover:bg-white disabled:opacity-40"
          disabled={!buffer}
          onClick={toggle}
        >
          {playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
          {playing ? 'Pause' : 'Play loop'}
        </button>
      </div>
    </div>
  )
}
