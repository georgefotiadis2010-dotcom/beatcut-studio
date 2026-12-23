import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { addTemplate, deleteTemplate, listTemplates, type Style, type Template } from '../api'
import starters from '../starters.json'

const CHIP = 'rounded-full border border-line px-3 py-1 text-xs hover:bg-white/5'

type Props = { style: Style; onChange: (style: Style) => void }

/** Ready-made looks. They change the look only, never the hooks or cover art. */
export default function Templates({ style, onChange }: Props) {
  const [saved, setSaved] = useState<Template[]>([])
  const [name, setName] = useState('')
  const [before, setBefore] = useState<Style | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  useEffect(() => {
    listTemplates().then(setSaved, fail)
  }, [])

  function apply(look: Partial<Style>) {
    setBefore(style)
    onChange({ ...style, ...look })
  }

  async function save() {
    if (!name.trim()) return
    try {
      const created = await addTemplate(name.trim(), style)
      setSaved((list) => [...list, created])
      setName('')
      setError(null)
    } catch (e) {
      fail(e)
    }
  }

  async function remove(template: Template) {
    if (!window.confirm(`Delete the template "${template.name}"?`)) return
    try {
      await deleteTemplate(template.id)
      setSaved((list) => list.filter((t) => t.id !== template.id))
    } catch (e) {
      fail(e)
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Genre starters">
        {starters.map((starter) => (
          <button key={starter.name} className={CHIP} onClick={() => apply(starter.style as Partial<Style>)}>
            {starter.name}
          </button>
        ))}
      </div>
      {saved.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Your templates">
          {saved.map((template) => (
            <span key={template.id} className="flex items-center rounded-full border border-line text-xs">
              <button className="rounded-l-full py-1 pl-3 hover:text-accent" onClick={() => apply(template.style)}>
                {template.name}
              </button>
              <button
                aria-label={`Delete template ${template.name}`}
                className="px-2 py-1 text-zinc-400 hover:text-red-300"
                onClick={() => remove(template)}
              >
                <X size={12} aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}
      {before && (
        <button
          className="text-xs text-zinc-400 underline hover:text-ink"
          onClick={() => {
            onChange(before)
            setBefore(null)
          }}
        >
          Undo, go back to my last look
        </button>
      )}
      <form
        className="flex gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <input
          aria-label="Template name"
          placeholder="Save this look as…"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1.5 placeholder:text-zinc-400"
        />
        <button className="rounded-md border border-line px-3 hover:bg-white/5">Save</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </>
  )
}
