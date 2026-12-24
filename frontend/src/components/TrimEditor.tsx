import { ChevronLeft, ChevronRight, Pause, Play, Zap } from 'lucide-react'
import { audioUrl, type Project } from '../api'
import { formatTime, moveEdge, shiftBars, windowAt, type Trim } from '../trim'
import { useLoopPlayer } from '../useLoopPlayer'
import Waveform from './Waveform'

const LENGTHS = [15, 30, 60]
const SECTION_COLORS: Record<string, string> = {
  Intro: 'bg-white/20',
  Verse: 'bg-[#5fd0ff]/75',
  'Chorus/Drop': 'bg-[#00c884]',
}
const BUTTON =
  'flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-[10.5px] font-semibold tracking-[0.08em] text-white/75 uppercase transition hover:border-white/[0.18] hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40'

type Player = {
  buffer: AudioBuffer | null
  error: boolean
  playing: boolean
  toggle: () => void
  position: () => number
}

type Props = {
  project: Project
  trim: Trim
  onTrim: (trim: Trim) => void
  onTempo: (factor: number) => void
  player?: Player
}

export default function TrimEditor({ project, trim, onTrim, onTempo, player }: Props) {
  const own = useLoopPlayer(player ? '' : audioUrl(project.id), player ? null : trim)
  const { buffer, error, playing, toggle, position } = player ?? own
  const length = trim.end - trim.start
  const beat = 60 / project.bpm

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-white/90" title={project.name}>
          {project.name}
        </h2>
        <span className="rounded-full border border-[#00c884]/35 bg-[#00c884]/[0.10] px-2.5 py-1 text-[10px] font-semibold tracking-[0.12em] whitespace-nowrap text-[#00c884] uppercase tabular-nums">
          {project.bpm} BPM
        </span>
        <div className="flex overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.04] text-[10.5px] font-semibold tracking-[0.08em] text-white/75">
          <button
            className="px-2.5 py-1 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
            disabled={project.tempo_factor <= 0.5}
            onClick={() => onTempo(project.tempo_factor / 2)}
            aria-label="Halve the tempo"
          >
            ÷2
          </button>
          <button
            className="border-l border-white/[0.08] px-2.5 py-1 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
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
          <p className="flex h-22 items-center justify-center text-sm text-white/45">
            {error ? "This song's audio couldn't be loaded." : 'Loading waveform…'}
          </p>
        )}
        <div className="mt-1 flex h-1.5 gap-px overflow-hidden rounded-full bg-white/[0.04]" aria-hidden>
          {project.sections.map((s) => (
            <div
              key={s.start}
              title={`${s.label} ${formatTime(s.start)}–${formatTime(s.end)}`}
              className={SECTION_COLORS[s.label]}
              style={{ flex: `${s.end - s.start} 1 0` }}
            />
          ))}
        </div>
        <ul className="mt-2 flex gap-3 text-xs text-white/45">
          {[...new Set(project.sections.map((s) => s.label))].map((label) => (
            <li key={label} className="flex items-center gap-1.5">
              <span className={`size-2 rounded-full ${SECTION_COLORS[label]}`} />
              {label}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex items-center justify-between text-xs text-white/85 tabular-nums">
        <button className={BUTTON} onClick={() => onTrim(shiftBars(project, trim, -1))} aria-label="Move back one bar">
          <ChevronLeft size={15} aria-hidden />
        </button>
        <span>
          {formatTime(trim.start)} – {formatTime(trim.end)}
          <span className="ml-2 text-white/45">{length.toFixed(1)}s</span>
        </span>
        <button className={BUTTON} onClick={() => onTrim(shiftBars(project, trim, 1))} aria-label="Move forward one bar">
          <ChevronRight size={15} aria-hidden />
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
              className={`${BUTTON} ${active ? 'border-white bg-white text-black hover:border-white hover:bg-zinc-200 hover:text-black' : ''}`}
              onClick={() => onTrim(windowAt(project, trim.start, seconds))}
            >
              {seconds}s
            </button>
          )
        })}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button className={BUTTON} onClick={() => onTrim(windowAt(project, project.suggested_start, length))}>
          <Zap size={14} aria-hidden />
          Snap to Drop
        </button>
        <button
          className="flex items-center justify-center gap-1.5 rounded-full bg-white px-3 py-2 text-[10.5px] font-semibold tracking-[0.12em] text-black uppercase transition hover:bg-zinc-200 disabled:opacity-40"
          disabled={!buffer}
          onClick={toggle}
        >
          {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
          {playing ? 'Pause' : 'Play loop'}
        </button>
      </div>
    </div>
  )
}
