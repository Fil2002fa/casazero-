'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input, Label } from '@/components/ui/Input'
import { DEFAULT_SLOT, SlotFields } from '@/components/SlotFields'
import { MAX_SLOTS, type StaffInput } from '@/lib/tickets'
import { addDaysTo, dayLongIT, type Slot } from '@/lib/ticket-visits'

const NAMES = ['Primo orario', 'Secondo orario', 'Terzo orario']
type Mode = 'appuntamento_fissato' | 'orari_proposti'

/** Quando si va: un orario già deciso insieme, oppure fino a tre tra cui far scegliere. */
export function VisitPlanner({ today, who, whom, canPropose, common, initial, startMode, error, isPending, onSubmit, onCancel }: {
  today: string
  /** Nome di chi ha segnalato. */
  who: string
  /** 'ad Anna' */
  whom: string
  canPropose: boolean
  common: boolean
  initial?: Slot[]
  startMode?: Mode
  error: string | null
  isPending: boolean
  onSubmit: (action: Mode, input: StaffInput) => void
  onCancel?: () => void
}) {
  const [mode, setMode] = useState<Mode>(canPropose ? startMode ?? 'orari_proposti' : 'appuntamento_fissato')
  const [slots, setSlots] = useState<Slot[]>(initial?.length ? initial : [DEFAULT_SLOT])
  const [access, setAccess] = useState(!common)
  const [note, setNote] = useState<string | null>(null)
  const proposing = mode === 'orari_proposti'
  const shown = proposing ? slots : slots.slice(0, 1)
  const first = shown.map(s => s.data).filter(Boolean).sort()[0]
  const ready = shown.every(s => s.data && s.dalle && s.alle > s.dalle) && (!proposing || first > today)
  const hint = !proposing ? (canPropose ? `${who} riceve il riepilogo.` : 'Nel portale non c’è un residente da avvisare: diglielo tu.')
    : first && first <= today ? 'Gli orari da far scegliere partono da domani. Per oggi usa Orario già concordato.'
    : first ? `${who} può scegliere fino a ${dayLongIT(addDaysTo(first, -1))}.` : `${who} sceglie dal portale.`

  return (
    <form className="space-y-4" aria-label="Quando si va" onSubmit={e => { e.preventDefault(); onSubmit(mode, { slots: shown, access, text: note ?? '' }) }}>
      {canPropose && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Come si decide l’orario">
          {([['orari_proposti', 'Proponi degli orari', `${who} ne sceglie uno`], ['appuntamento_fissato', 'Orario già concordato', 'L’avete deciso insieme']] as const).map(([m, title, sub]) => (
            <label key={m} className="flex-1 basis-52 rounded-lg border border-border bg-surface px-4 py-3 cursor-pointer has-[:checked]:border-brand-dark has-[:checked]:bg-brand-dark/6 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-brand-dark/20">
              <input type="radio" name="modo" className="sr-only" checked={mode === m} onChange={() => setMode(m)} />
              <span className="block text-[15px] leading-normal font-medium text-neutral-900">{title}</span>
              <span className="block text-[15px] leading-normal text-neutral-600">{sub}</span>
            </label>
          ))}
        </div>
      )}
      {shown.map((s, i) => (
        <fieldset key={i} className="min-w-0">
          {proposing && shown.length > 1 && (
            <legend className="mb-2 text-[15px] leading-normal text-neutral-600">
              {NAMES[i]}
              {i > 0 && <button type="button" className="ml-3 min-h-9 text-brand-dark underline underline-offset-2" onClick={() => setSlots(slots.filter((_, n) => n !== i))}>Togli</button>}
            </legend>
          )}
          <SlotFields value={s} onChange={v => setSlots(slots.map((x, n) => (n === i ? v : x)))} min={proposing ? addDaysTo(today, 1) : today} disabled={isPending} />
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        {proposing && slots.length < MAX_SLOTS && <button type="button" className="min-h-11 lg:min-h-9 text-[15px] leading-normal font-medium text-brand-dark underline underline-offset-2" onClick={() => setSlots([...slots, { ...slots[slots.length - 1], data: '' }])}>Aggiungi un altro orario</button>}
        {note === null && <button type="button" className="min-h-11 lg:min-h-9 text-[15px] leading-normal font-medium text-brand-dark underline underline-offset-2" onClick={() => setNote('')}>Aggiungi una nota</button>}
      </div>
      {note !== null && <div className="max-w-xl"><Label htmlFor="nota-visita">Nota per il residente</Label><Input id="nota-visita" autoFocus maxLength={300} value={note} onChange={e => setNote(e.target.value)} placeholder="Per esempio: serve libero il mobile del bagno" /></div>}
      {!proposing && canPropose && (
        <label className="flex items-center gap-3 min-h-11 lg:min-h-0 text-[15px] leading-normal text-neutral-900 cursor-pointer">
          <input type="checkbox" className="w-4 h-4 accent-brand-dark" checked={access} onChange={e => setAccess(e.target.checked)} />
          Serve qualcuno in casa
        </label>
      )}
      <p className="text-[15px] leading-normal text-neutral-600">{hint}</p>
      {error && <p role="alert" className="text-[15px] leading-normal text-status-overdue">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isPending || !ready}>{isPending ? 'Salvo…' : proposing ? `Manda ${whom}` : 'Salva la visita'}</Button>
        {onCancel && <Button type="button" variant="ghost" disabled={isPending} onClick={onCancel}>Annulla</Button>}
      </div>
    </form>
  )
}
