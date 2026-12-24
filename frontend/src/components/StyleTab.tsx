import { Plus, X } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import type { CaptionStyle, Style } from '../api'
import captions from '../captions.json'
import FileDrop from './FileDrop'
import Templates from './Templates'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-b border-white/[0.08] pb-5 last:border-0">
      <h2 className="text-[9px] font-semibold tracking-[0.28em] text-white/55 uppercase">{title}</h2>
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
    <div role="group" aria-label={label} className="flex rounded-lg border border-white/[0.08] bg-[#0f0f0f] p-[2px]">
      {options.map((option) => (
        <button
          key={option.value}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`flex-1 rounded-[6px] px-1.5 py-1.5 text-[9px] font-semibold tracking-[0.12em] whitespace-nowrap uppercase transition ${
            option.value === value ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/65'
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
      <div className="flex justify-between text-xs">
        <label htmlFor={id} className="text-white/45">
          {label}
        </label>
        <span className="text-white/75 tabular-nums">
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
        className="viryl-range mt-2 w-full cursor-pointer"
      />
    </div>
  )
}

type ToggleProps = { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }

function Toggle({ label, hint, checked, onChange }: ToggleProps) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <span className="block text-xs font-medium text-white/85">{label}</span>
        <span className="block text-[11px] text-white/45">{hint}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-[15px] w-[28px] shrink-0 rounded-full transition-colors ${
          checked ? 'bg-white/60' : 'bg-white/[0.14]'
        }`}
      >
        <span
          className={`absolute top-[2.5px] size-[10px] rounded-full transition-[left,background-color] ${
            checked ? 'left-[15px] bg-[#111]' : 'left-[2.5px] bg-white/45'
          }`}
        />
      </button>
    </div>
  )
}

type ColorProps = { label: string; value: string; onChange: (hex: string) => void }

function ColorPicker({ label, value, onChange }: ColorProps) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <div className="flex items-center gap-3 text-xs">
      <span className="flex-1 text-white/45">{label}</span>
      <input
        type="color"
        aria-label={`Pick ${label.toLowerCase()}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-9 cursor-pointer rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5"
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
        className="w-22 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 font-mono text-[11px] text-white/85 tabular-nums focus:border-white/30 focus:outline-none"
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
            { value: '0.5', label: 'Half' },
            { value: '1', label: '1 beat' },
            { value: '2', label: '2 beats' },
            { value: '4', label: 'Bar' },
            { value: 'dynamic', label: 'Energy' },
          ]}
          onChange={(cut_density) => set({ cut_density })}
        />
        {style.cut_density === 'dynamic' && (
          <p className="text-xs text-white/45">Cuts faster in loud parts and slower in quiet ones.</p>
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
              className="w-full resize-none rounded-lg border border-white/[0.08] bg-white/[0.03] py-2 pr-9 pl-3 text-[11px] leading-snug text-white/75 outline-none placeholder:text-white/25 focus:border-white/25"
            />
            {hooks.length > 1 && (
              <button
                aria-label={`Remove hook ${i + 1}`}
                onClick={() => {
                  setHooks(hooks.filter((_, j) => j !== i))
                  onHookShown(0)
                }}
                className="absolute top-1.5 right-1.5 rounded p-1 text-white/45 transition hover:bg-white/[0.06] hover:text-white"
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
            className="flex items-center gap-1.5 text-xs font-medium text-white/80 transition hover:text-white"
          >
            <Plus size={14} aria-hidden />
            Add another hook
          </button>
        )}
        {usedHooks > 1 && (
          <p className="text-xs text-white/45">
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
        <div role="group" aria-label="Caption styles" className="grid grid-cols-3 gap-1.5">
          {LOOKS.map(({ value, label }) => (
            <button
              key={value}
              aria-pressed={looks.includes(value)}
              onClick={() => toggleLook(value)}
              className={`rounded-lg border px-2 py-1.5 text-[10px] font-medium whitespace-nowrap transition viryl-style-block ${
                looks.includes(value) ? 'viryl-style-block-selected text-white' : 'viryl-style-block-default'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-white/45">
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
              className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs text-white/85 placeholder:text-white/25 focus:border-white/25 focus:outline-none"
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
