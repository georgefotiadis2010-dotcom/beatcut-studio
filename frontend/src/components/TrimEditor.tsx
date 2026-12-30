import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Crosshair, Magnet, Minus, Pause, Play, Plus, Zap } from 'lucide-react'
import { audioUrl, type Project } from '../api'
import {
  formatPreciseTime,
  formatTime,
  moveEdge,
  nudgeEdge,
  parseTimeInput,
  shiftBars,
  windowAt,
  type Edge,
  type Trim,
} from '../trim'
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

function TimeInput({
  label,
  value,
  onCommit,
  onNudge,
  stepTitle,
}: {
  label: string
  value: number
  onCommit: (seconds: number) => void
  onNudge: (dir: -1 | 1, fine: boolean) => void
  stepTitle: string
}) {
  const [draft, setDraft] = useState(formatPreciseTime(value))
  useEffect(() => {
    setDraft(formatPreciseTime(value))
  }, [value])

  const commit = () => {
    const parsed = parseTimeInput(draft)
    if (parsed !== null) onCommit(parsed)
    else setDraft(formatPreciseTime(value))
  }

  return (
    <div className="flex flex-col gap-1 rounded-lg border border-white/[0.08] bg-[#101012] p-1.5">
      <span className="px-1 text-[8.5px] font-semibold tracking-[0.16em] text-white/40 uppercase">{label}</span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          title={`Nudge ${label.toLowerCase()} earlier (${stepTitle})`}
          aria-label={`Nudge ${label.toLowerCase()} earlier`}
          onClick={(e) => onNudge(-1, e.shiftKey)}
          className="flex size-6 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] text-white/65 transition hover:border-white/25 hover:text-white"
        >
          <Minus size={11} aria-hidden />
        </button>
        <input
          type="text"
          inputMode="decimal"
          aria-label={`${label} time`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit()
              e.currentTarget.blur()
            } else if (e.key === 'Escape') {
              setDraft(formatPreciseTime(value))
              e.currentTarget.blur()
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
              e.preventDefault()
              onNudge(1, e.shiftKey)
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
              e.preventDefault()
              onNudge(-1, e.shiftKey)
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-center font-mono text-[11px] font-semibold text-white/90 tabular-nums outline-none"
        />
        <button
          type="button"
          title={`Nudge ${label.toLowerCase()} later (${stepTitle})`}
          aria-label={`Nudge ${label.toLowerCase()} later`}
          onClick={(e) => onNudge(1, e.shiftKey)}
          className="flex size-6 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] text-white/65 transition hover:border-white/25 hover:text-white"
        >
          <Plus size={11} aria-hidden />
        </button>
      </div>
    </div>
  )
}

function readTrimView(projectId: string): { zoom: number; snap: boolean } {
  try {
    const raw = localStorage.getItem(`beatcut.trimView.${projectId}`)
    if (!raw) return { zoom: 1, snap: true }
    const parsed = JSON.parse(raw) as { zoom?: unknown; snap?: unknown }
    const zoom = typeof parsed.zoom === 'number' && Number.isFinite(parsed.zoom)
      ? Math.max(1, Math.min(16, parsed.zoom))
      : 1
    const snap = typeof parsed.snap === 'boolean' ? parsed.snap : true
    return { zoom, snap }
  } catch {
    return { zoom: 1, snap: true }
  }
}

export default function TrimEditor({ project, trim, onTrim, onTempo, player }: Props) {
  const own = useLoopPlayer(player ? '' : audioUrl(project.id), player ? null : trim)
  const { buffer, error, playing, toggle, position } = player ?? own
  const [zoom, setZoom] = useState(() => readTrimView(project.id).zoom)
  const [snap, setSnap] = useState(() => readTrimView(project.id).snap)
  const [focusToken, setFocusToken] = useState(0)

  useEffect(() => {
    try {
      localStorage.setItem(`beatcut.trimView.${project.id}`, JSON.stringify({ zoom, snap }))
    } catch {
      // Ignore storage quota errors for ephemeral UI prefs.
    }
  }, [project.id, zoom, snap])

  const length = trim.end - trim.start
  const beat = 60 / project.bpm

  const handleEdge = (edge: Edge, targetSec: number) => {
    onTrim(moveEdge(project, trim, edge, targetSec, snap))
  }

  const handleNudge = (edge: Edge, dir: -1 | 1, fine: boolean) => {
    const useSnap = snap && !fine
    onTrim(nudgeEdge(project, trim, edge, dir, useSnap, fine ? 0.05 : 0.1))
  }

  const focusSelection = () => {
    if (zoom < 1.5) setZoom(Math.min(16, Math.max(2, Math.round((project.duration_sec / Math.max(4, length * 1.4)) * 10) / 10)))
    setFocusToken((n) => n + 1)
  }

  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-white/90" title={project.name}>
          {project.name}
        </h2>
        <span className="rounded-full border border-[#00c884]/35 bg-[#00c884]/[0.10] px-2.5 py-1 text-[10px] font-semibold tracking-[0.12em] whitespace-nowrap text-[#00c884] uppercase tabular-nums">
          {project.bpm} BPM
        </span>
        <div className="flex overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.04] text-[10.5px] font-semibold tracking-[0.08em] text-white/75">
          <button
            type="button"
            className="px-2.5 py-1 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
            disabled={project.tempo_factor <= 0.5}
            onClick={() => onTempo(project.tempo_factor / 2)}
            aria-label="Halve the tempo"
          >
            ÷2
          </button>
          <button
            type="button"
            className="border-l border-white/[0.08] px-2.5 py-1 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
            disabled={project.tempo_factor >= 2}
            onClick={() => onTempo(project.tempo_factor * 2)}
            aria-label="Double the tempo"
          >
            ×2
          </button>
        </div>
      </div>

      {/* Waveform zoom & snap toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Zoom out waveform"
            onClick={() => setZoom((z) => Math.max(1, Math.round((z / 1.5) * 10) / 10))}
            disabled={zoom <= 1}
            className="flex size-6 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] text-white/65 transition hover:border-white/25 hover:text-white disabled:opacity-30"
          >
            <Minus size={11} aria-hidden />
          </button>
          <input
            type="range"
            aria-label="Waveform zoom"
            min={1}
            max={16}
            step={0.5}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="viryl-range w-20 cursor-pointer"
          />
          <button
            type="button"
            aria-label="Zoom in waveform"
            onClick={() => setZoom((z) => Math.min(16, Math.round((z * 1.5) * 10) / 10))}
            disabled={zoom >= 16}
            className="flex size-6 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] text-white/65 transition hover:border-white/25 hover:text-white disabled:opacity-30"
          >
            <Plus size={11} aria-hidden />
          </button>
          <span className="w-8 text-center font-mono text-[9.5px] text-white/50 tabular-nums">
            {zoom.toFixed(zoom % 1 === 0 ? 0 : 1)}×
          </span>
          {zoom > 1.01 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="rounded border border-white/[0.10] bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-semibold text-white/65 uppercase transition hover:border-white/25 hover:text-white"
            >
              Fit
            </button>
          )}
          <button
            type="button"
            onClick={focusSelection}
            title="Zoom & center on selected section"
            className="inline-flex items-center gap-1 rounded border border-white/[0.10] bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-semibold text-white/65 uppercase transition hover:border-white/25 hover:text-white"
          >
            <Crosshair size={10} aria-hidden />
            Focus
          </button>
        </div>

        <button
          type="button"
          aria-pressed={snap}
          onClick={() => setSnap((on) => !on)}
          title={snap ? 'Snapping edges to beats (hold Shift to nudge freely)' : 'Free exact positioning (click to snap to beats)'}
          className={`inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-[9.5px] font-semibold tracking-[0.1em] uppercase transition ${
            snap
              ? 'border-[#00c884]/45 bg-[#00c884]/[0.12] text-[#00c884]'
              : 'border-white/[0.10] bg-white/[0.04] text-white/55 hover:border-white/25 hover:text-white'
          }`}
        >
          <Magnet size={10} aria-hidden />
          {snap ? 'Beat Snap' : 'Free'}
        </button>
      </div>

      <div>
        {buffer ? (
          <Waveform
            buffer={buffer}
            trim={trim}
            playing={playing}
            position={position}
            zoom={zoom}
            onZoomChange={setZoom}
            beats={project.beats}
            downbeats={project.downbeats}
            snap={snap}
            focusToken={focusToken}
            onChange={(next, edge) =>
              onTrim(
                edge
                  ? moveEdge(project, trim, edge, next[edge], snap)
                  : windowAt(project, next.start, length, snap),
              )
            }
          />
        ) : (
          <p className="flex h-[92px] items-center justify-center rounded-lg border border-white/[0.08] bg-[#09090b] text-sm text-white/45">
            {error ? "This song's audio couldn't be loaded." : 'Loading waveform…'}
          </p>
        )}

        {/* Clickable song section map */}
        <div className="mt-1.5 flex h-2 gap-px overflow-hidden rounded-full bg-white/[0.04]">
          {project.sections.map((s) => (
            <button
              key={s.start}
              type="button"
              title={`Jump to ${s.label} (${formatTime(s.start)}–${formatTime(s.end)})`}
              aria-label={`Jump to ${s.label}`}
              onClick={() => onTrim(windowAt(project, s.start, length, snap))}
              className={`${SECTION_COLORS[s.label] ?? 'bg-white/20'} transition-opacity hover:opacity-100 opacity-85`}
              style={{ flex: `${s.end - s.start} 1 0` }}
            />
          ))}
        </div>
        <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-white/45">
          <ul className="flex gap-3">
            {[...new Set(project.sections.map((s) => s.label))].map((label) => (
              <li key={label} className="flex items-center gap-1.5">
                <span className={`size-2 rounded-full ${SECTION_COLORS[label]}`} />
                {label}
              </li>
            ))}
          </ul>
          <span className="hidden text-[9.5px] text-white/30 sm:inline">⌘/Ctrl + scroll to zoom</span>
        </div>
      </div>

      {/* Precise Start / End edge controls */}
      <div className="grid grid-cols-2 gap-2">
        <TimeInput
          label="Start"
          value={trim.start}
          stepTitle={snap ? '1 beat · Shift = 0.05s' : '0.10s · Shift = 0.05s'}
          onCommit={(sec) => handleEdge('start', sec)}
          onNudge={(dir, fine) => handleNudge('start', dir, fine)}
        />
        <TimeInput
          label="End"
          value={trim.end}
          stepTitle={snap ? '1 beat · Shift = 0.05s' : '0.10s · Shift = 0.05s'}
          onCommit={(sec) => handleEdge('end', sec)}
          onNudge={(dir, fine) => handleNudge('end', dir, fine)}
        />
      </div>

      <div className="flex items-center justify-between text-xs text-white/85 tabular-nums">
        <button
          type="button"
          className={BUTTON}
          onClick={() => onTrim(shiftBars(project, trim, -1))}
          aria-label="Move back one bar"
        >
          <ChevronLeft size={15} aria-hidden />
          <span className="hidden sm:inline">−1 Bar</span>
        </button>
        <span className="font-mono text-[11px] text-white/65">
          Length <span className="font-semibold text-white">{length.toFixed(2)}s</span>
        </span>
        <button
          type="button"
          className={BUTTON}
          onClick={() => onTrim(shiftBars(project, trim, 1))}
          aria-label="Move forward one bar"
        >
          <span className="hidden sm:inline">+1 Bar</span>
          <ChevronRight size={15} aria-hidden />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {LENGTHS.map((seconds) => {
          const active = Math.abs(length - seconds) <= beat / 2 + 0.05
          return (
            <button
              key={seconds}
              type="button"
              aria-pressed={active}
              disabled={project.duration_sec < seconds}
              className={`${BUTTON} ${active ? 'border-white bg-white text-black hover:border-white hover:bg-zinc-200 hover:text-black' : ''}`}
              onClick={() => onTrim(windowAt(project, trim.start, seconds, snap))}
            >
              {seconds}s
            </button>
          )
        })}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className={BUTTON}
          onClick={() => onTrim(windowAt(project, project.suggested_start, length, snap))}
        >
          <Zap size={14} aria-hidden />
          Snap to Drop
        </button>
        <button
          type="button"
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
