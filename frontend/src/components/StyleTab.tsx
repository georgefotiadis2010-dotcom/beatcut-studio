import { Plus, X } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import type { CaptionStyle, Style } from '../api'
import captions from '../captions.json'
import FileDrop from './FileDrop'
import Templates from './Templates'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-b border-line pb-5 last:border-0">
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  )
}

type ChoiceProps<T> = {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}

function Choice<T extends string | number>({ label, value, options, onChange }: ChoiceProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex gap-2">
      {options.map((option) => (
        <button
          key={option.value}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`flex-1 rounded-md border px-2 py-2 text-sm whitespace-nowrap ${
            option.value === value ? 'border-accent text-accent' : 'border-line hover:bg-white/5'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

type SliderProps = {
  label: string
  value: number
  min: number
  max: number
  unit: string
  onChange: (value: number) => void
}

function Slider({ label, value, min, max, unit, onChange }: SliderProps) {
  const id = useId()
  return (
    <div>
      <div className="flex justify-between text-sm">
        <label htmlFor={id} className="text-zinc-400">
          {label}
        </label>
        <span className="tabular-nums">
          {value}
          {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 w-full accent-accent"
      />
    </div>
  )
}

type ToggleProps = { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }

function Toggle({ label, hint, checked, onChange }: ToggleProps) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 accent-accent"
      />
      <span>
        {label}
        <span className="block text-xs text-zinc-400">{hint}</span>
      </span>
    </label>
  )
}

type ColorProps = { label: string; value: string; onChange: (hex: string) => void }

function ColorPicker({ label, value, onChange }: ColorProps) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="flex-1 text-zinc-400">{label}</span>
      <input
        type="color"
        aria-label={`Pick ${label.toLowerCase()}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent"
      />
      <input
        aria-label={`${label} hex code`}
        value={text}
        maxLength={7}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value)
          const hex = e.target.value.trim().replace(/^#?/, '#').toLowerCase()
          if (/^#[0-9a-f]{6}$/.test(hex)) onChange(hex)
        }}
        onBlur={() => setText(value)}
        className="w-22 rounded-md border border-line bg-bg px-2 py-1.5 tabular-nums"
      />
    </div>
  )
}

const MAX_HOOKS = 5

const LOOKS = Object.entries(captions).map(([value, { label }]) => ({ value: value as CaptionStyle, label }))

type Props = {
  style: Style
  cover: string | null
  onCover: (file: File) => void
  onChange: (style: Style) => void
  /** Called with the hook being edited, so the preview can show it. */
  onHookShown: (index: number) => void
  /** Called with the caption style just clicked, so the preview can show it. */
  onLookShown: (look: CaptionStyle) => void
}

export default function StyleTab({ style, cover, onCover, onChange, onHookShown, onLookShown }: Props) {
  const set = (changes: Partial<Style>) => onChange({ ...style, ...changes })
  const hooks = [style.hook_text, ...style.more_hooks]
  const setHooks = ([hook_text, ...more_hooks]: string[]) => set({ hook_text, more_hooks })
  const looks = style.caption_styles

  function toggleLook(look: CaptionStyle) {
    const next = looks.includes(look) ? looks.filter((l) => l !== look) : [...looks, look]
    if (next.length === 0) return onLookShown(look) // one always stays on
    set({ caption_styles: next })
    onLookShown(next.includes(look) ? look : next[0])
  }

  const usedHooks = hooks.filter((h) => h.trim()).length

  return (
    <div className="space-y-5">
      <Section title="Templates">
        <Templates
          style={style}
          onChange={(next) => {
            onChange(next)
            onLookShown(next.caption_styles[0])
          }}
        />
      </Section>

      <Section title="Cut every">
        <Choice
          label="Cut every"
          value={style.cut_density}
          options={[
            { value: '1', label: '1 beat' },
            { value: '2', label: '2 beats' },
            { value: '4', label: '4 beats' },
            { value: 'dynamic', label: 'Energy' },
          ]}
          onChange={(cut_density) => set({ cut_density })}
        />
        {style.cut_density === 'dynamic' && (
          <p className="text-xs text-zinc-400">Cuts faster in loud parts and slower in quiet ones.</p>
        )}
      </Section>

      <Section title="Text on screen">
        <Choice
          label="Text on screen"
          value={style.show}
          options={[
            { value: 'both', label: 'Both' },
            { value: 'lyrics', label: 'Lyrics' },
            { value: 'hook', label: 'Hook' },
            { value: 'none', label: 'None' },
          ]}
          onChange={(show) => set({ show })}
        />
      </Section>

      <Section title="Hooks">
        {hooks.map((hook, i) => (
          <div key={i} className="relative">
            <textarea
              aria-label={`Hook ${i + 1}`}
              rows={2}
              maxLength={120}
              placeholder={i === 0 ? 'Text shown for the first 3 seconds' : 'Another hook to try'}
              value={hook}
              onFocus={() => onHookShown(i)}
              onChange={(e) => setHooks(hooks.map((h, j) => (j === i ? e.target.value : h)))}
              className="w-full resize-none rounded-md border border-line bg-bg py-2 pr-9 pl-3 text-sm placeholder:text-zinc-400"
            />
            {hooks.length > 1 && (
              <button
                aria-label={`Remove hook ${i + 1}`}
                onClick={() => {
                  setHooks(hooks.filter((_, j) => j !== i))
                  onHookShown(0)
                }}
                className="absolute top-1.5 right-1.5 rounded p-1 text-zinc-400 hover:bg-white/5 hover:text-ink"
              >
                <X size={14} aria-hidden />
              </button>
            )}
          </div>
        ))}
        {hooks.length < MAX_HOOKS && (
          <button
            onClick={() => {
              setHooks([...hooks, ''])
              onHookShown(hooks.length)
            }}
            className="flex items-center gap-1.5 text-sm text-accent hover:brightness-110"
          >
            <Plus size={14} aria-hidden />
            Add another hook
          </button>
        )}
        {usedHooks > 1 && (
          <p className="text-xs text-zinc-400">
            {usedHooks > style.variant_count
              ? `Only the first ${style.variant_count} of your ${usedHooks} hooks will be used. Generate more videos to use them all.`
              : 'Each video uses the next hook in the list.'}
          </p>
        )}
        <Slider
          label="Size"
          value={style.hook_size}
          min={48}
          max={140}
          unit="px"
          onChange={(hook_size) => set({ hook_size })}
        />
        <Choice
          label="Hook position"
          value={style.hook_position}
          options={[
            { value: 'top', label: 'Top' },
            { value: 'upper-mid', label: 'Upper-mid' },
            { value: 'center', label: 'Center' },
          ]}
          onChange={(hook_position) => set({ hook_position })}
        />
      </Section>

      <Section title="Captions">
        <div role="group" aria-label="Caption styles" className="grid grid-cols-3 gap-2">
          {LOOKS.map(({ value, label }) => (
            <button
              key={value}
              aria-pressed={looks.includes(value)}
              onClick={() => toggleLook(value)}
              className={`rounded-md border px-2 py-2 text-sm whitespace-nowrap ${
                looks.includes(value) ? 'border-accent text-accent' : 'border-line hover:bg-white/5'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-zinc-400">
          {looks.length > 1 ? 'Your videos take turns through these styles.' : 'Pick more than one to mix styles across your videos.'}
        </p>
        <ColorPicker
          label="Text color"
          value={style.text_color}
          onChange={(text_color) => set({ text_color })}
        />
        <ColorPicker label="Accent color" value={style.accent} onChange={(accent) => set({ accent })} />
        <Toggle
          label="Keep in safe zone"
          hint="Raises captions above the TikTok and Reels buttons."
          checked={style.safe_zone}
          onChange={(safe_zone) => set({ safe_zone })}
        />
      </Section>

      <Section title="Effects">
        <Toggle
          label="Beat zoom"
          hint="A small punch-in at the start of each bar."
          checked={style.beat_zoom}
          onChange={(beat_zoom) => set({ beat_zoom })}
        />
        <Slider
          label="Darken footage"
          value={style.dark_overlay}
          min={0}
          max={50}
          unit="%"
          onChange={(dark_overlay) => set({ dark_overlay })}
        />
        <Slider
          label="Film grain"
          value={style.grain}
          min={0}
          max={100}
          unit="%"
          onChange={(grain) => set({ grain })}
        />
        <Toggle
          label="Vignette"
          hint="Darkens the corners."
          checked={style.vignette}
          onChange={(vignette) => set({ vignette })}
        />
        <Toggle
          label="Widescreen bars"
          hint="Black strips at the top and bottom."
          checked={style.bars}
          onChange={(bars) => set({ bars })}
        />
      </Section>

      <Section title="Ending">
        <Toggle
          label="End on your cover art"
          hint="Comes in on a beat, near the end."
          checked={style.ending}
          onChange={(ending) => set({ ending })}
        />
        {style.ending && (
          <>
            {cover && <img src={cover} alt="Cover art" className="mx-auto max-h-32 rounded-md" />}
            <FileDrop
              accept="image/*"
              label={cover ? 'Replace cover art' : 'Add cover art'}
              busy={null}
              compact
              onFiles={([file]) => onCover(file)}
            />
            <input
              aria-label="Text under the cover art"
              maxLength={60}
              placeholder="Text under the art, like Out now"
              value={style.ending_text}
              onChange={(e) => set({ ending_text: e.target.value })}
              className="w-full rounded-md border border-line bg-bg px-3 py-2 text-sm placeholder:text-zinc-400"
            />
            <Slider
              label="Length"
              value={style.ending_seconds}
              min={2}
              max={5}
              unit="s"
              onChange={(ending_seconds) => set({ ending_seconds })}
            />
          </>
        )}
      </Section>

      <Section title="Videos to generate">
        <Choice
          label="Videos to generate"
          value={style.variant_count}
          options={[1, 3, 5, 10, 25, 50].map((n) => ({ value: n, label: String(n) }))}
          onChange={(variant_count) => set({ variant_count })}
        />
      </Section>
    </div>
  )
}
