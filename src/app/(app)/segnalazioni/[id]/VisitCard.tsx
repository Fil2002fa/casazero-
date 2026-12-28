'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { TICKET_MAX_TEXT, type TicketRow } from '@/lib/tickets'
import { arrivalLabel, canResidentDo, dayLongIT, slotIsOver, slotLabel, visitOf, type Slot } from '@/lib/ticket-visits'
import { answerVisit } from '../actions'
import styles from '../segnalazioni.module.css'

type Ticket = Pick<TicketRow, 'id' | 'visit_state' | 'visit_slots' | 'visit_reply_by' | 'visit_access' | 'change_slot' | 'appointment_date' | 'appointment_time' | 'appointment_end'>

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const OFFLINE = 'Non è partita. Controlla la connessione e riprova.'

/** La visita fissata: quando, chi viene, e la strada per cambiarla. */
export function VisitCard({ ticket: t, now, comes, kept = false }: { ticket: Ticket; now: string; comes: string; kept?: boolean }) {
  const visit = visitOf(t, now)
  const when: Slot = { data: t.appointment_date ?? '', dalle: t.appointment_time ?? '', alle: t.appointment_end ?? '' }
  const over = slotIsOver(t, now)
  return (
    <section className={styles.step} aria-label="Visita">
      <p className={styles.stepLabel}>{kept ? 'Visita attuale, resta valida' : visit === 'confermata' ? 'Visita confermata' : 'Visita prevista'}</p>
      <p className={styles.stepTitle}>{cap(dayLongIT(when.data))}</p>
      <p className={styles.stepTime}>{arrivalLabel(when)}</p>
      <p className={styles.stepWho}>{comes} {t.visit_access ? 'Serve qualcuno in casa.' : 'Non serve che tu sia in casa.'}</p>
      {visit === 'da_verificare' && <p className={styles.stepWho}>Dopo la visita qui trovi com’è andata.</p>}
      {!kept && canResidentDo('orario_alternativo', visit, t.visit_access, over) && <Link href={`/segnalazioni/${t.id}/orario`} className={styles.onDark}>Chiedi un altro orario</Link>}
      {!kept && canResidentDo('visita_saltata', visit, t.visit_access, over) && <MissedVisit id={t.id} seen={t.visit_state ?? ''} />}
    </section>
  )
}

function MissedVisit({ id, seen }: { id: string; seen: string }) {
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  function send(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      try {
        const r = await answerVisit({ id, action: 'visita_saltata', seen, note })
        if (!r.ok) setError(r.error)
      } catch (err) {
        console.error('[segnalazioni] visita saltata non inviata', err)
        setError(OFFLINE)
      }
    })
  }
  if (!asking) return <button type="button" className={styles.onDark} onClick={() => setAsking(true)}>Il tecnico non è arrivato</button>
  return (
    <form onSubmit={send} className={styles.inCard}>
      <label className={styles.label} htmlFor="assente">Vuoi aggiungere qualcosa? <span className={styles.hint}>Facoltativo</span></label>
      <textarea id="assente" className={styles.text} style={{ minHeight: 78 }} maxLength={TICKET_MAX_TEXT} value={note} onChange={e => setNote(e.target.value)} />
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.askRow}>
        <button type="submit" className={styles.primary} disabled={isPending}>{isPending ? 'Invio…' : 'Sì, non è arrivato'}</button>
        <button type="button" className={styles.secondary} disabled={isPending} onClick={() => setAsking(false)}>Annulla</button>
      </div>
    </form>
  )
}

/** Uno degli orari proposti, oppure un altro. */
export function ChooseSlot({ ticket: t }: { ticket: Ticket }) {
  const slots = t.visit_slots ?? []
  const [picked, setPicked] = useState(-1)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const chosen = slots[picked]
  function confirm() {
    if (!chosen) return
    setError(null)
    startTransition(async () => {
      try {
        const r = await answerVisit({ id: t.id, action: 'orario_scelto', seen: t.visit_state ?? '', slot: chosen })
        if (!r.ok) setError(r.error)
      } catch (err) {
        console.error('[segnalazioni] orario non inviato', err)
        setError(OFFLINE)
      }
    })
  }
  return (
    <section className={styles.ask} aria-label="Scegli un orario">
      <h2>Scegli un orario</h2>
      <p>Serve qualcuno in casa. Rispondi entro {dayLongIT(t.visit_reply_by)}.</p>
      <fieldset className={styles.slots}>
        <legend className="sr-only">Orari proposti</legend>
        {slots.map((s, i) => (
          <label key={slotLabel(s)} className={styles.slot}>
            <input type="radio" name="slot" checked={picked === i} onChange={() => { setPicked(i); setError(null) }} />
            <span><strong>{cap(dayLongIT(s.data))}</strong>{arrivalLabel(s)}</span>
          </label>
        ))}
      </fieldset>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.stack}>
        <button type="button" className={styles.primary} disabled={isPending || !chosen} onClick={confirm}>{isPending ? 'Invio…' : 'Conferma questo orario'}</button>
        <Link href={`/segnalazioni/${t.id}/orario`} className={styles.secondary}>Nessuno di questi va bene</Link>
      </div>
    </section>
  )
}
