'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Input, Label, Textarea, FieldHelp } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import type { StaffAction, StaffInput } from '@/lib/tickets'
import type { Slot } from '@/lib/ticket-visits'

type Form = {
  title: string
  submit: string
  /** Campo di testo: una riga, un paragrafo, o nessuno. */
  text?: { label: string; placeholder: string; rows: 'one' | 'many'; max: number }
  date?: string
  /** Fasce che si possono scrivere. */
  slots?: 1 | 2
  help?: string
}
export type FormAction = Exclude<StaffAction, 'presa_in_carico' | 'promemoria_completato' | 'promemoria_annullato' | 'alternativa_accettata' | 'proposta_ritirata'>

const FORMS: Record<FormAction, Form> = {
  orari_proposti: { title: 'Tra quali orari può scegliere?', submit: 'Invia al residente', slots: 2, text: { label: 'Nota per il residente (facoltativa)', placeholder: 'Per esempio: serve accesso al bagno', rows: 'many', max: 1000 }, help: 'Proponi solo orari che il tecnico può tenere liberi: se il residente ne sceglie uno, l’appuntamento è confermato.' },
  appuntamento_fissato: { title: 'Che giorno avete deciso?', submit: 'Salva la visita', slots: 1, text: { label: 'Nota per il residente (facoltativa)', placeholder: 'Per esempio: d’accordo al telefono, serve accesso al bagno', rows: 'many', max: 1000 }, help: 'Il residente riceve il riepilogo.' },
  visita_annullata: { title: 'Perché la visita non si fa più', submit: 'Annulla la visita', text: { label: 'Motivo', placeholder: 'Il residente lo leggerà', rows: 'many', max: 1000 } },
  visita_saltata: { title: 'Perché la visita è saltata', submit: 'Salva e riprogramma', text: { label: 'Motivo', placeholder: 'Per esempio: tecnico non disponibile, oppure nessuno in casa', rows: 'many', max: 1000 }, help: 'Il residente lo legge. La segnalazione resta aperta.' },
  lavoro_parziale: { title: 'Cosa è stato fatto e cosa manca', submit: 'Salva, resta aperta', text: { label: 'In breve', placeholder: 'Per esempio: controllato lo scarico, va ordinato un ricambio', rows: 'many', max: 1000 }, help: 'Il residente lo legge. La segnalazione resta aperta: se aspetti un pezzo, metti un promemoria.' },
  risolta: { title: 'Cosa è stato fatto', submit: 'Risolto, chiedi conferma', text: { label: 'In breve', placeholder: 'Per esempio: sostituita la guarnizione dello scarico', rows: 'many', max: 1000 }, help: 'Il residente riceve la domanda “Il problema è risolto?”. Se risponde no, la segnalazione torna in Da fare.' },
  prossima_azione: { title: 'Prometti un aggiornamento', submit: 'Comunica', date: 'Entro il', text: { label: 'Su cosa lo aggiorni', placeholder: 'Per esempio: l’arrivo del ricambio', rows: 'one', max: 120 }, help: 'Il residente legge argomento e data. Non è un appuntamento.' },
  aggiornamento: { title: 'Scrivi al residente', submit: 'Invia', text: { label: 'Messaggio', placeholder: 'Per esempio: il ricambio è arrivato, ora fissiamo la visita', rows: 'many', max: 1000 }, help: 'Lo riceve per email e lo trova nella segnalazione, dove può rispondere.' },
  incaricato: { title: 'Chi va sul posto?', submit: 'Salva', text: { label: 'Nome', placeholder: 'Ditta o persona', rows: 'one', max: 80 }, help: 'Il residente vede questo nome.' },
  respinta: { title: 'Cosa vi siete detti?', submit: 'Chiudi la segnalazione', text: { label: 'In breve', placeholder: 'Per esempio: sentiti al telefono, ci pensa la ditta che ha montato la tenda', rows: 'many', max: 1000 }, help: 'Prima parlane a voce. Il residente legge questa riga e la segnalazione si chiude.' },
  promemoria_impostato: { title: 'Promemoria per te', submit: 'Salva', date: 'Quando', text: { label: 'Cosa devi fare', placeholder: 'Per esempio: chiamare il magazzino', rows: 'one', max: 120 }, help: 'Il residente non lo vede.' },
  promemoria_modificato: { title: 'Modifica il promemoria', submit: 'Salva', date: 'Quando', text: { label: 'Cosa devi fare', placeholder: 'Per esempio: chiamare il magazzino', rows: 'one', max: 120 }, help: 'Il residente non lo vede.' },
}

export type Act = (action: StaffAction, input: StaffInput, onDone?: () => void) => void

/** Un atto alla volta: errore, attesa e aggiornamento della pagina in un posto solo. */
export function useAct(send: (action: StaffAction, input: StaffInput) => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) {
  const router = useRouter()
  const { showToast } = useToast()
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const run: Act = (action, input, onDone) => {
    setError(null)
    startTransition(async () => {
      try {
        const r = await send(action, input)
        if (!r.ok) { setError(r.error); return }
        showToast('success', r.message ?? 'Salvato.')
        onDone?.()
        router.refresh()
      } catch (err) {
        console.error('[segnalazioni] atto non salvato', err)
        setError('Non è stato salvato. Controlla la connessione e riprova.')
      }
    })
  }
  return { run, error, isPending, clear: () => setError(null) }
}

const EMPTY: Slot = { data: '', dalle: '', alle: '' }
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return ''
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function ActForm({ action, today, initial, suppliers = [], accessDefault = true, warning, error, isPending, onSubmit, onCancel }: {
  action: FormAction
  today: string
  initial?: { text?: string; date?: string; slots?: Slot[] }
  suppliers?: string[]
  accessDefault?: boolean
  /** Conseguenza da leggere prima di confermare. */
  warning?: string | null
  error: string | null
  isPending: boolean
  onSubmit: (input: StaffInput) => void
  onCancel: () => void
}) {
  const f = FORMS[action]
  const fid = useId()
  const [text, setText] = useState(initial?.text ?? '')
  const [date, setDate] = useState(initial?.date ?? '')
  const [slots, setSlots] = useState<Slot[]>(initial?.slots?.length ? initial.slots : [EMPTY])
  const [replyBy, setReplyBy] = useState('')
  const [access, setAccess] = useState(accessDefault)
  const proposing = action === 'orari_proposti'
  const minSlot = proposing ? addDays(today, 1) : today

  // Scadenza proposta da sola: il giorno prima della prima fascia, finché non la si cambia a mano.
  const first = slots.map(s => s.data).filter(Boolean).sort()[0]
  const suggested = first ? addDays(first, -1) : ''
  const deadline = replyBy || suggested

  const setSlot = (i: number, patch: Partial<Slot>) => setSlots(slots.map((s, n) => (n === i ? { ...s, ...patch } : s)))

  return (
    <form className="rounded-xl border border-border bg-background p-4 space-y-4" onSubmit={e => { e.preventDefault(); onSubmit({ text, date, slots: f.slots ? slots : undefined, replyBy: deadline, access }) }}>
      <p className="text-sm font-medium text-neutral-900">{f.title}</p>
      {warning && <p className="rounded-lg bg-status-inprogress/8 px-3 py-2 text-sm text-neutral-900">{warning}</p>}

      {f.slots && slots.map((s, i) => (
        <fieldset key={i} className="min-w-0">
          <legend className="text-[13px] font-medium text-neutral-700 mb-2">{proposing ? (i === 0 ? 'Primo orario' : 'Secondo orario') : 'Quando arriva'}</legend>
          <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3 max-w-xl">
            <div className="col-span-2 sm:col-span-1"><Label htmlFor={`${fid}-d${i}`}>Giorno</Label><Input id={`${fid}-d${i}`} type="date" min={minSlot} value={s.data} onChange={e => setSlot(i, { data: e.target.value })} /></div>
            <div><Label htmlFor={`${fid}-a${i}`}>Dalle</Label><Input id={`${fid}-a${i}`} type="time" step={300} value={s.dalle} onChange={e => setSlot(i, { dalle: e.target.value })} /></div>
            <div><Label htmlFor={`${fid}-b${i}`}>Alle</Label><Input id={`${fid}-b${i}`} type="time" step={300} value={s.alle} onChange={e => setSlot(i, { alle: e.target.value })} /></div>
          </div>
        </fieldset>
      ))}
      {f.slots === 2 && (
        slots.length === 1
          ? <Button type="button" variant="ghost" onClick={() => setSlots([...slots, EMPTY])}>Aggiungi un secondo orario</Button>
          : <Button type="button" variant="ghost" onClick={() => setSlots(slots.slice(0, 1))}>Togli il secondo orario</Button>
      )}
      {proposing && (
        <div className="max-w-52">
          <Label htmlFor={`${fid}-r`}>Il residente risponde entro il</Label>
          <Input id={`${fid}-r`} type="date" min={today} max={suggested || undefined} value={deadline} onChange={e => setReplyBy(e.target.value)} />
        </div>
      )}
      {action === 'appuntamento_fissato' && (
        <label className="flex items-center gap-3 min-h-11 lg:min-h-0 text-sm text-neutral-900 cursor-pointer">
          <input type="checkbox" className="w-4 h-4 accent-brand-dark" checked={access} onChange={e => setAccess(e.target.checked)} />
          Serve qualcuno in casa
        </label>
      )}

      {action === 'incaricato' && suppliers.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Fornitori di questa residenza">
          {suppliers.map(s => (
            <Button key={s} type="button" variant="secondary" aria-pressed={text === s} onClick={() => setText(s)} className={text === s ? 'border-brand-dark text-brand-dark' : undefined}>{s}</Button>
          ))}
        </div>
      )}
      {f.text && (
        <div>
          <Label htmlFor={`${fid}-t`}>{f.text.label}</Label>
          {f.text.rows === 'one'
            ? <Input id={`${fid}-t`} value={text} onChange={e => setText(e.target.value)} placeholder={f.text.placeholder} maxLength={f.text.max} autoFocus />
            : <Textarea id={`${fid}-t`} value={text} onChange={e => setText(e.target.value)} placeholder={f.text.placeholder} maxLength={f.text.max} autoFocus={!f.slots} />}
        </div>
      )}
      {f.date && (
        <div className="max-w-52"><Label htmlFor={`${fid}-w`}>{f.date}</Label><Input id={`${fid}-w`} type="date" min={today} value={date} onChange={e => setDate(e.target.value)} /></div>
      )}
      {f.help && <FieldHelp>{f.help}</FieldHelp>}

      {error && <p role="alert" className="text-sm text-status-overdue">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isPending}>{isPending ? 'Salvo…' : f.submit}</Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={isPending}>Lascia stare</Button>
      </div>
    </form>
  )
}
