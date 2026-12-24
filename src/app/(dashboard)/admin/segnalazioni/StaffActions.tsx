'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Input, Label, Textarea, FieldHelp } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { canStaffDo, type StaffAction, type TicketStatus } from '@/lib/tickets'
import { useSafeTransition } from '@/lib/use-safe-transition'
import { actOnGroup, actOnTicket } from './actions'

type Target = { ticketId: string } | { groupId: string }

const TEXTS: Record<Exclude<StaffAction, 'presa_in_carico'>, { button: string; title: string; label: string; placeholder: string; submit: string; help?: string }> = {
  prossima_azione: { button: 'Prossima azione', title: 'Cosa succede adesso, e per quando', label: 'Azione', placeholder: 'Per esempio: sopralluogo dell’idraulico', submit: 'Salva', help: 'Il residente la legge nel portale e per email.' },
  appuntamento_fissato: { button: 'Fissa appuntamento', title: 'Appuntamento con il residente', label: 'Nota per il residente (facoltativa)', placeholder: 'Per esempio: serve accesso al bagno', submit: 'Fissa' },
  incaricato: { button: 'Chi interviene', title: 'Chi interviene', label: 'Nome', placeholder: 'Ditta o persona', submit: 'Salva', help: 'Il residente vede questo nome.' },
  risolta: { button: 'Segna come risolta', title: 'Cosa è stato fatto', label: 'In breve', placeholder: 'Per esempio: sostituita la guarnizione dello scarico', submit: 'Segna come risolta', help: 'Il residente riceve la domanda “È tutto a posto?”. Se risponde no, la segnalazione torna qui.' },
  respinta: { button: 'Non accogliere', title: 'Perché non la accogli', label: 'Motivo', placeholder: 'Spiega in modo chiaro, il residente lo leggerà', submit: 'Non accogliere', help: 'La segnalazione si chiude. Il motivo resta nello storico.' },
}

export function StaffActions({ target, statuses, today, suppliers = [], withResident = true }: {
  target: Target
  /** Uno per il dettaglio, tutti quelli della pratica per la pratica. */
  statuses: TicketStatus[]
  today: string
  /** Fornitori suggeriti: solo all'impresa. */
  suppliers?: string[]
  /** false per le osservazioni di un rapporto: nessun residente le legge. */
  withResident?: boolean
}) {
  const router = useRouter()
  const { showToast } = useToast()
  const [open, setOpen] = useState<Exclude<StaffAction, 'presa_in_carico'> | null>(null)
  const [text, setText] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useSafeTransition()
  const fid = useId()

  const can = (a: StaffAction) => statuses.some(s => canStaffDo(a, s))

  function show(a: typeof open) {
    setOpen(prev => (prev === a ? null : a)); setText(''); setDate(''); setTime(''); setError(null)
  }

  function run(action: StaffAction) {
    setError(null)
    startTransition(async () => {
      try {
        if ('ticketId' in target) {
          const r = await actOnTicket({ id: target.ticketId, action, text, date, time })
          if (!r.ok) { setError(r.error); return }
          showToast('success', 'Salvato.')
        } else {
          const r = await actOnGroup({ groupId: target.groupId, action, text, date, time })
          if (!r.ok) { setError(r.error); return }
          showToast('success', r.done === 1 ? 'Aggiornata 1 segnalazione.' : `Aggiornate ${r.done} segnalazioni.`)
        }
        show(null)
        router.refresh()
      } catch (err) {
        console.error('[segnalazioni] atto non salvato', err)
        setError('Non è stato salvato. Controlla la connessione e riprova.')
      }
    })
  }

  const t = open ? TEXTS[open] : null
  const oneLine = open === 'prossima_azione' || open === 'incaricato'
  const list = (['prossima_azione', 'appuntamento_fissato', 'incaricato', 'risolta', 'respinta'] as const).filter(can).filter(a => withResident || a !== 'appuntamento_fissato')
  if (!can('presa_in_carico') && list.length === 0) return null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {can('presa_in_carico') && (
          <Button onClick={() => run('presa_in_carico')} disabled={isPending}>{isPending && !open ? 'Salvo…' : 'Prendi in carico'}</Button>
        )}
        {list.map(a => (
          <Button key={a} variant="secondary" aria-expanded={open === a} onClick={() => show(a)} disabled={isPending} className={open === a ? 'border-brand-dark text-brand-dark' : undefined}>
            {TEXTS[a].button}
          </Button>
        ))}
      </div>

      {t && open && (
        <form className="rounded-xl border border-border bg-background p-4 space-y-4" onSubmit={e => { e.preventDefault(); run(open) }}>
          <p className="text-sm font-medium text-neutral-900">{t.title}</p>
          <div>
            <Label htmlFor={`${fid}-t`}>{t.label}</Label>
            {oneLine
              ? <Input id={`${fid}-t`} value={text} onChange={e => setText(e.target.value)} placeholder={t.placeholder} maxLength={open === 'incaricato' ? 80 : 120} list={open === 'incaricato' && suppliers.length > 0 ? `${fid}-s` : undefined} autoFocus />
              : <Textarea id={`${fid}-t`} value={text} onChange={e => setText(e.target.value)} placeholder={t.placeholder} maxLength={1000} autoFocus />}
            {open === 'incaricato' && suppliers.length > 0 && <datalist id={`${fid}-s`}>{suppliers.map(s => <option key={s} value={s} />)}</datalist>}
            {t.help && withResident && <FieldHelp>{t.help}</FieldHelp>}
          </div>
          {(open === 'prossima_azione' || open === 'appuntamento_fissato') && (
            <div className="grid grid-cols-2 gap-3 max-w-md">
              <div><Label htmlFor={`${fid}-d`}>{open === 'prossima_azione' ? 'Entro il' : 'Giorno'}</Label><Input id={`${fid}-d`} type="date" min={today} value={date} onChange={e => setDate(e.target.value)} /></div>
              {open === 'appuntamento_fissato' && <div><Label htmlFor={`${fid}-h`}>Ora</Label><Input id={`${fid}-h`} type="time" step={300} value={time} onChange={e => setTime(e.target.value)} /></div>}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-status-overdue">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={isPending}>{isPending ? 'Salvo…' : t.submit}</Button>
            <Button type="button" variant="ghost" onClick={() => show(null)} disabled={isPending}>Annulla</Button>
          </div>
        </form>
      )}
      {error && !open && <p role="alert" className="text-sm text-status-overdue">{error}</p>}
    </div>
  )
}
