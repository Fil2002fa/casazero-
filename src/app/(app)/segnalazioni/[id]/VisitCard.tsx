'use client'

import { useId, useState, useTransition } from 'react'
import { TICKET_MAX_TEXT, type TicketRow } from '@/lib/tickets'
import { arrivalLabel, canResidentDo, dayLongIT, slotIsOver, slotLabel, visitOf, type ResidentVisitAction, type Slot } from '@/lib/ticket-visits'
import { answerVisit } from '../actions'
import styles from '../segnalazioni.module.css'

type Ticket = Pick<TicketRow, 'id' | 'visit_state' | 'visit_slots' | 'visit_reply_by' | 'visit_access' | 'appointment_date' | 'appointment_time' | 'appointment_end' | 'assignee_name'>

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** La visita, sempre in uno spazio suo: scegliere, sapere quando, cambiare. */
export function VisitCard({ ticket: t, now, who }: { ticket: Ticket; now: string; who: string }) {
  const visit = visitOf(t, now)
  const slots = t.visit_slots ?? []
  const over = slotIsOver(t, now)
  const can = (a: ResidentVisitAction) => canResidentDo(a, visit, t.visit_access, over)
  const [picked, setPicked] = useState(slots.length === 1 ? 0 : -1)
  const [mode, setMode] = useState<'orario' | 'richiamata' | 'assente' | 'menu' | null>(null)
  const [slot, setSlot] = useState<Slot>({ data: '', dalle: '', alle: '' })
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const fid = useId()

  function send(action: ResidentVisitAction, payload: { slot?: Slot; note?: string } = {}) {
    setError(null)
    startTransition(async () => {
      try {
        const r = await answerVisit({ id: t.id, action, seen: t.visit_state ?? '', ...payload })
        if (!r.ok) { setError(r.error); return }
        setMode(null)
      } catch (err) {
        console.error('[segnalazioni] risposta sulla visita non inviata', err)
        setError('Non è partita. Controlla la connessione e riprova.')
      }
    })
  }
  const go = (m: typeof mode) => { setMode(m); setError(null) }
  const alert = error && <p className={styles.error} role="alert">{error}</p>
  const losing = visit === 'confermata'
  const comes = t.assignee_name ? `Interviene ${t.assignee_name}.` : `Se ne occupa ${who}.`

  // ── Altro orario, richiamata, tecnico non arrivato ──
  if (mode) {
    const back = <button type="button" className={styles.secondary} disabled={isPending} onClick={() => go(mode === 'menu' || !losing ? null : 'menu')}>Indietro</button>
    return (
      <section className={styles.ask} aria-label="Appuntamento">
        {mode === 'menu' ? (
          <>
            <h2>{losing ? 'Vuoi cambiare orario?' : 'Nessun orario va bene?'}</h2>
            <p>{losing ? `Se continui, l’appuntamento di ${slotLabel({ data: t.appointment_date ?? '', dalle: t.appointment_time ?? '', alle: t.appointment_end ?? '' })} viene annullato. Il nuovo orario vale solo dopo la conferma.` : 'Proponi tu un orario, oppure fatti richiamare.'}</p>
            <div className={styles.stack}>
              <button type="button" className={styles.primary} onClick={() => go('orario')}>Proponi un altro orario</button>
              <button type="button" className={styles.secondary} onClick={() => go('richiamata')}>Chiedi di essere richiamato</button>
              <button type="button" className={styles.quiet} onClick={() => go(null)}>{losing ? 'Tieni l’appuntamento' : 'Torna agli orari'}</button>
            </div>
          </>
        ) : mode === 'orario' ? (
          <form onSubmit={e => { e.preventDefault(); send('orario_alternativo', { slot, note }) }} noValidate>
            <h2>Quando puoi essere in casa?</h2>
            <p>È una richiesta: l’appuntamento vale solo dopo la conferma.</p>
            <div className={styles.field}><label className={styles.label} htmlFor={`${fid}-d`}>Giorno</label><input id={`${fid}-d`} type="date" min={now.slice(0, 10)} className={styles.input} value={slot.data} onChange={e => setSlot({ ...slot, data: e.target.value })} /></div>
            <div className={styles.pair}>
              <div className={styles.field}><label className={styles.label} htmlFor={`${fid}-a`}>Dalle</label><input id={`${fid}-a`} type="time" className={styles.input} value={slot.dalle} onChange={e => setSlot({ ...slot, dalle: e.target.value })} /></div>
              <div className={styles.field}><label className={styles.label} htmlFor={`${fid}-b`}>Alle</label><input id={`${fid}-b`} type="time" className={styles.input} value={slot.alle} onChange={e => setSlot({ ...slot, alle: e.target.value })} /></div>
            </div>
            {alert}
            <div className={styles.stack}><button type="submit" className={styles.primary} disabled={isPending}>{isPending ? 'Invio…' : 'Invia la richiesta'}</button>{back}</div>
          </form>
        ) : (
          <form onSubmit={e => { e.preventDefault(); send(mode === 'assente' ? 'visita_saltata' : 'richiamata_chiesta', { note }) }}>
            <h2>{mode === 'assente' ? 'Il tecnico non è arrivato?' : 'Ti facciamo richiamare'}</h2>
            <p>{mode === 'assente' ? `Avvisiamo ${who}: ti proporrà un nuovo orario.` : `${cap(who)} ti chiama per trovare un orario.`}</p>
            <div className={styles.field}><label className={styles.label} htmlFor={`${fid}-n`}>{mode === 'assente' ? 'Vuoi aggiungere qualcosa?' : 'Quando è meglio chiamarti?'} <span className={styles.hint}>(facoltativo)</span></label><textarea id={`${fid}-n`} className={styles.text} style={{ minHeight: 78 }} maxLength={TICKET_MAX_TEXT} value={note} onChange={e => setNote(e.target.value)} /></div>
            {alert}
            <div className={styles.stack}>
              <button type="submit" className={styles.primary} disabled={isPending}>{isPending ? 'Invio…' : mode === 'assente' ? 'Sì, non è arrivato' : 'Chiedi di essere richiamato'}</button>
              {mode === 'assente' ? <button type="button" className={styles.secondary} disabled={isPending} onClick={() => go(null)}>Indietro</button> : back}
            </div>
          </form>
        )}
      </section>
    )
  }

  if (visit === 'proposta') {
    const chosen = slots[picked]
    return (
      <section className={styles.ask} aria-label="Appuntamento">
        <h2>Scegli un orario</h2>
        <p>{comes} Serve qualcuno in casa. Rispondi entro {dayLongIT(t.visit_reply_by)}.</p>
        <fieldset className={styles.slots}>
          <legend className="sr-only">Orari proposti</legend>
          {slots.map((s, i) => (
            <label key={slotLabel(s)} className={styles.slot}>
              <input type="radio" name={`${fid}-slot`} checked={picked === i} onChange={() => { setPicked(i); setError(null) }} />
              <span><strong>{cap(dayLongIT(s.data))}</strong>Arrivo {arrivalLabel(s)}</span>
            </label>
          ))}
        </fieldset>
        {alert}
        <div className={styles.stack}>
          <button type="button" className={styles.primary} disabled={isPending || !chosen} onClick={() => chosen && send('orario_scelto', { slot: chosen })}>
            {isPending ? 'Invio…' : chosen ? `Conferma ${dayLongIT(chosen.data)}` : 'Scegli un orario'}
          </button>
          <button type="button" className={styles.secondary} disabled={isPending} onClick={() => go('menu')}>Nessun orario va bene</button>
        </div>
      </section>
    )
  }

  if (visit === 'confermata' || visit === 'da_verificare') {
    const when: Slot = { data: t.appointment_date ?? '', dalle: t.appointment_time ?? '', alle: t.appointment_end ?? '' }
    return (
      <section className={styles.step} aria-label="Appuntamento">
        <p className={styles.stepLabel}>{visit === 'confermata' ? 'Appuntamento confermato' : 'Visita prevista'}</p>
        <p className={styles.stepTitle}>{cap(dayLongIT(when.data))}</p>
        <p className={styles.stepTime}>Arrivo {arrivalLabel(when)}</p>
        <p className={styles.stepWho}>{comes} {t.visit_access ? 'Serve qualcuno in casa.' : 'Non serve che tu sia in casa.'}</p>
        {visit === 'da_verificare' && <p className={styles.stepWho}>Dopo la visita qui trovi l’esito.</p>}
        {can('orario_alternativo') && <button type="button" className={styles.onDark} onClick={() => go('menu')}>Cambia orario</button>}
        {can('visita_saltata') && <button type="button" className={styles.onDark} onClick={() => go('assente')}>Il tecnico non è arrivato</button>}
      </section>
    )
  }

  const wait = {
    proposta_scaduta: ['Gli orari proposti sono scaduti', `Ora tocca a ${who}: ti farà una nuova proposta. Se vuoi, proponi tu un orario.`],
    alternativa: ['Richiesta inviata', `Hai chiesto ${slots[0] ? slotLabel(slots[0]) : 'un altro orario'}. Non è ancora un appuntamento: aspetta la conferma.`],
    richiamata: ['Ti facciamo richiamare', `Ora tocca a ${who}. Per ora non devi fare altro.`],
    da_riprogrammare: ['Visita da riprogrammare', `Ora tocca a ${who}: ti proporrà un nuovo orario.`],
    nessuna: null,
  }[visit]
  if (!wait) return null
  return (
    <section className={styles.step} aria-label="Appuntamento">
      <p className={styles.stepLabel}>Appuntamento</p>
      <p className={styles.stepTitle}>{wait[0]}</p>
      <p className={styles.stepWho}>{wait[1]}</p>
      {can('orario_alternativo') && <button type="button" className={styles.onDark} onClick={() => go('orario')}>{visit === 'alternativa' ? 'Cambia la richiesta' : 'Proponi un orario'}</button>}
    </section>
  )
}
