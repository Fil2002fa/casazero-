'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { closeBlock, firstName, toName, type StaffAction, type StaffInput, type TicketAssignee, type TicketReminder, type TicketRow } from '@/lib/tickets'
import { arrivalLabel, dayLongIT, slotLabel, visitOf, type Slot } from '@/lib/ticket-visits'
import { formatDateIT } from '@/lib/formatDate'
import { ActForm, useAct, type FormAction } from '../ActForm'
import { actOnTicket } from '../actions'
import { CompanyBox, type Companies } from './CompanyBox'
import { VisitPlanner } from './VisitPlanner'

type Desk = Pick<TicketRow, 'id' | 'status' | 'scope' | 'has_resident' | 'reopened' | 'question' | 'resident_news' | 'change_slot'
  | 'visit_state' | 'visit_slots' | 'visit_reply_by' | 'visit_access' | 'appointment_date' | 'appointment_time' | 'appointment_end'>
/** Ultima cosa scritta dal residente, se non è ancora stata segnata come vista. */
export type News = { answerTo: string | null; text: string | null; cannot: boolean; photos: string[]; when: string }

const CARD = 'bg-surface rounded-xl border border-border p-4 lg:p-6'
const H2 = 'text-lg font-semibold text-text-primary'

function useDesk(t: Desk) {
  const [open, setOpen] = useState<FormAction | null>(null)
  const act = useAct((action, input) => actOnTicket({ id: t.id, action, seen: t.visit_state ?? '', ...input }))
  const toggle = (a: FormAction) => { act.clear(); setOpen(open === a ? null : a) }
  const close = () => { act.clear(); setOpen(null) }
  return { ...act, open, toggle, close, done: () => setOpen(null) }
}

export function TicketDesk({ ticket: t, now, residentName, residence, assignee, companies, message, news, reopenedNote }: {
  ticket: Desk
  now: string
  residentName: string | null
  residence: string
  assignee: TicketAssignee | null
  companies: Companies
  /** Testo per la ditta: domanda di disponibilità, oppure riepilogo a visita fissata. */
  message: string
  news: News | null
  /** Cosa ha scritto il residente riaprendo, e cosa era stato fatto prima. */
  reopenedNote: { why: string | null; before: string | null } | null
}) {
  const visitAct = useDesk(t)
  const askAct = useDesk(t)
  const newsAct = useDesk(t)
  const closeAct = useDesk(t)
  const company = useAct((action, input) => actOnTicket({ id: t.id, action, seen: t.visit_state ?? '', ...input }))
  const [planning, setPlanning] = useState(false)
  const today = now.slice(0, 10)
  const visit = visitOf(t, now)
  const common = t.scope === 'parti_comuni'
  const who = firstName(residentName) ?? 'Il residente'
  const whom = toName(residentName)
  const appointment: Slot = { data: t.appointment_date ?? '', dalle: t.appointment_time ?? '', alle: t.appointment_end ?? '' }
  const busy = visitAct.isPending || askAct.isPending || newsAct.isPending || closeAct.isPending || company.isPending
  // Si correggono gli orari già proposti ancora validi: quelli passati non servono più.
  const proposed = visit === 'proposta' || visit === 'proposta_scaduta' ? (t.visit_slots ?? []).filter(s => s.data > today) : []

  const button = (d: ReturnType<typeof useDesk>, a: FormAction, label: string, variant: 'primary' | 'secondary' = 'secondary') => (
    <Button key={a} variant={variant} aria-expanded={d.open === a} disabled={busy} onClick={() => { setPlanning(false); d.toggle(a) }}
      className={d.open === a && variant === 'secondary' ? 'border-brand-dark text-brand-dark' : undefined}>{label}</Button>
  )
  const form = (d: ReturnType<typeof useDesk>, title?: string) => d.open
    ? <ActForm key={d.open} action={d.open} title={title} today={today} error={d.error} isPending={d.isPending} onCancel={d.close} onSubmit={input => d.run(d.open!, input, d.done)} />
    : d.error && !planning && <p role="alert" className="text-sm text-status-overdue">{d.error}</p>
  const direct = (action: StaffAction, input: StaffInput = {}) => { setPlanning(false); visitAct.close(); visitAct.run(action, input) }

  const planner = (startMode?: 'appuntamento_fissato' | 'orari_proposti', cancellable = true) => (
    <VisitPlanner key={`${t.visit_state}-${startMode}`} today={today} who={who} whom={whom} canPropose={t.has_resident} common={common} startMode={startMode}
      initial={visit === 'confermata' ? [appointment] : proposed} error={visitAct.open ? null : visitAct.error} isPending={visitAct.isPending}
      onSubmit={(action, input) => visitAct.run(action, input, () => setPlanning(false))} onCancel={cancellable ? () => { setPlanning(false); visitAct.clear() } : undefined} />
  )
  const plan = (label: string, variant: 'primary' | 'secondary' = 'secondary') => (
    <Button variant={variant} aria-expanded={planning} disabled={busy} onClick={() => { visitAct.close(); setPlanning(!planning) }}>{label}</Button>
  )
  const change = visit === 'confermata' ? t.change_slot : visit === 'alternativa' ? t.visit_slots?.[0] ?? null : null

  const VISIT: Record<typeof visit, { title: string; body?: React.ReactNode; actions?: React.ReactNode; plannerOpen?: boolean; mode?: 'appuntamento_fissato' | 'orari_proposti' }> = {
    nessuna: { title: 'Quando si va?', plannerOpen: true },
    proposta: {
      title: `Aspetti la scelta di ${firstName(residentName) ?? 'chi ha segnalato'}`,
      body: <><ul className="list-disc pl-5">{(t.visit_slots ?? []).map(s => <li key={slotLabel(s)}>{slotLabel(s)}</li>)}</ul><p className="mt-1">Risponde entro {dayLongIT(t.visit_reply_by)}. Tieni liberi questi orari.</p></>,
      actions: <>{plan('Cambia gli orari')}<Button variant="ghost" disabled={busy} onClick={() => direct('proposta_ritirata')}>Ritira la proposta</Button></>,
    },
    proposta_scaduta: {
      title: `${who} non ha risposto agli orari`, body: 'Proponine altri, oppure scrivi l’orario che avete concordato.', mode: 'orari_proposti',
      actions: <>{plan('Proponi altri orari', 'primary')}<Button variant="ghost" disabled={busy} onClick={() => direct('proposta_ritirata')}>Ritira la proposta</Button></>,
    },
    alternativa: {
      title: `${who} chiede un altro orario`, mode: 'orari_proposti',
      body: <><p className="text-base font-medium text-neutral-900 first-letter:uppercase">{change ? slotLabel(change) : ''}</p><p>Controlla che chi mandi sia libero, poi conferma.</p></>,
      actions: <><Button disabled={busy} onClick={() => direct('alternativa_accettata', { slots: change ? [change] : [] })}>Conferma questo orario</Button>{plan('Proponi altri orari')}</>,
    },
    confermata: {
      title: 'Visita confermata', mode: 'appuntamento_fissato',
      body: <><p className="text-base font-medium text-neutral-900 first-letter:uppercase">{dayLongIT(appointment.data)}, {arrivalLabel(appointment)}</p>{!t.visit_access && <p>Non serve nessuno in casa.</p>}</>,
      actions: <>{button(visitAct, 'risolta', 'Il lavoro è stato fatto')}{plan('Cambia orario')}{button(visitAct, 'visita_annullata', 'Annulla la visita')}</>,
    },
    da_verificare: {
      title: 'Com’è andata la visita?', body: `Era prevista ${slotLabel(appointment)}.`,
      actions: <>{button(visitAct, 'risolta', 'Il lavoro è stato fatto', 'primary')}{button(visitAct, 'lavoro_parziale', 'Serve un’altra visita')}{button(visitAct, 'visita_saltata', 'Non si è fatta')}</>,
    },
    da_riprogrammare: { title: 'Visita da riprogrammare', plannerOpen: true },
  }
  const v = VISIT[visit]

  const visitBox = (
    <section className={`${CARD} space-y-4`} aria-label="Visita" key="visita">
      <div className="space-y-1">
        <h2 className={H2}>{v.title}</h2>
        {v.body && <div className="text-sm text-neutral-600 space-y-1">{v.body}</div>}
      </div>
      {visit === 'confermata' && change && (
        <div className="rounded-xl bg-status-inprogress/8 px-4 py-3 space-y-3">
          <div className="text-sm text-neutral-900">
            <p className="font-medium">{who} chiede un altro orario: {slotLabel(change)}</p>
            <p className="text-neutral-600">Finché non rispondi vale la visita qui sopra.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => direct('alternativa_accettata', { slots: [change] })}>Conferma il nuovo orario</Button>
            <Button variant="secondary" disabled={busy} onClick={() => direct('cambio_rifiutato', { slots: [change] })}>Tieni quello di prima</Button>
          </div>
        </div>
      )}
      {v.actions && <div className="flex flex-wrap gap-2">{v.actions}</div>}
      {(v.plannerOpen || planning) && planner(v.mode, !v.plannerOpen)}
      {!(v.plannerOpen || planning) && form(visitAct)}
    </section>
  )
  const companyBox = (
    <section className={CARD} aria-label="Chi mandi" key="ditta">
      <CompanyBox assignee={assignee} companies={companies} residence={residence} resident={who} message={message} run={company.run} error={company.error} isPending={busy} />
    </section>
  )

  return (
    <div className="space-y-6">
      {t.status === 'nuova' && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-status-inprogress/8 px-4 py-3" aria-label="Segnalazione nuova">
          <p className="text-sm text-neutral-900"><span className="font-medium">Nuova.</span> {t.has_resident ? `Se non sai ancora quando, fai sapere ${whom} che la segui.` : 'Nessuno la segue ancora.'}</p>
          <Button variant="secondary" disabled={busy} onClick={() => newsAct.run('presa_in_carico', {})}>Prendi in carico</Button>
          {!news && newsAct.error && <p role="alert" className="w-full text-sm text-status-overdue">{newsAct.error}</p>}
        </section>
      )}

      {t.reopened && (
        <div className="rounded-xl bg-status-inprogress/8 px-4 py-3 text-sm text-neutral-900">
          <p className="font-medium">Riaperta: {who} dice che il problema c’è ancora</p>
          {reopenedNote?.why && <p className="mt-1 whitespace-pre-line break-words">“{reopenedNote.why}”</p>}
          {reopenedNote?.before && <p className="mt-1 text-neutral-600 whitespace-pre-line break-words">Intervento precedente: {reopenedNote.before}</p>}
        </div>
      )}

      {news && (
        <section className="bg-surface rounded-xl border-2 border-brand-dark p-4 lg:p-6 space-y-3" aria-label="Novità dal residente">
          <div>
            <h2 className={H2}>{news.answerTo ? `${who} ha risposto` : `${who} ha aggiunto un aggiornamento`}</h2>
            {news.answerTo && <p className="text-sm text-neutral-600 break-words">Avevi chiesto: {news.answerTo}</p>}
          </div>
          {news.cannot && <p className="text-base text-neutral-900">Non riesce a farlo.</p>}
          {news.text && <p className="text-base text-neutral-900 whitespace-pre-line break-words">{news.text}</p>}
          <Photos urls={news.photos} />
          <p className="text-sm text-neutral-500 tabular-nums">{news.when}</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => newsAct.run('novita_vista', {})}>Ho visto</Button>
            {button(newsAct, 'domanda', 'Chiedi altro')}
          </div>
          {form(newsAct, `Cosa vuoi chiedere ${whom}?`)}
        </section>
      )}

      {/* Prima si decide chi e quando; a visita fissata comanda la visita. */}
      {visit === 'nessuna' ? [companyBox, visitBox] : [visitBox, companyBox]}

      {t.has_resident && (
        <section className={`${CARD} space-y-3`} aria-label="Ti manca un dettaglio">
          {t.question ? (
            <>
              <h2 className={H2}>Aspetti la risposta di {firstName(residentName) ?? 'chi ha segnalato'}</h2>
              <p className="text-sm text-neutral-900 break-words">{t.question}</p>
              <p className="text-sm text-neutral-600">Quando risponde, la trovi tra le cose da fare.</p>
              {button(askAct, 'domanda', 'Cambia la domanda')}
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className={H2}>Ti manca un dettaglio?</h2><p className="text-sm text-neutral-600">{who} risponde qui, anche con una foto.</p></div>
              {button(askAct, 'domanda', `Chiedi ${whom}`)}
            </div>
          )}
          {form(askAct, `Cosa vuoi chiedere ${whom}?`)}
        </section>
      )}

      {visit !== 'da_verificare' && visit !== 'confermata' && t.status === 'in_lavorazione' && (
        <details className="px-1">
          <summary className="flex items-center min-h-11 lg:min-h-9 w-fit cursor-pointer rounded text-sm text-neutral-600 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-dark/20">Chiudi senza visita</summary>
          <div className="space-y-3 pt-2">
            {closeBlock(t, now) ? <p className="text-sm text-neutral-600">{closeBlock(t, now)}</p> : (
              <>
                <div className="flex flex-wrap gap-2">{button(closeAct, 'risolta', 'Risolto a distanza')}{button(closeAct, 'respinta', 'Non serve intervenire')}</div>
                {form(closeAct)}
              </>
            )}
          </div>
        </details>
      )}
    </div>
  )
}

export function Photos({ urls }: { urls: string[] }) {
  if (urls.length === 0) return null
  return (
    <div className="flex flex-wrap gap-2">
      {urls.map((url, i) => (
        <a key={url} href={url} target="_blank" rel="noreferrer" aria-label={`Apri la foto ${i + 1}`}
          className="block w-28 h-28 rounded-lg overflow-hidden bg-background focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-dark/20">
          {/* eslint-disable-next-line @next/next/no-img-element -- indirizzo firmato a tempo, non ottimizzabile */}
          <img src={url} alt="" loading="lazy" className="w-full h-full object-cover" />
        </a>
      ))}
    </div>
  )
}

/** Uno solo, privato. Si modifica, si completa, si annulla. */
export function ReminderBox({ ticket: t, now, reminder, who }: { ticket: Desk; now: string; reminder: TicketReminder | null; who: string }) {
  const d = useDesk(t)
  const today = now.slice(0, 10)
  const editing = d.open === 'promemoria_modificato' || d.open === 'promemoria_impostato'
  return (
    <section className={CARD} aria-label="Ricordamelo">
      <h2 className="text-sm font-medium text-neutral-900 mb-3">Ricordamelo</h2>
      {editing ? (
        <ActForm key={d.open} action={d.open!} today={today} error={d.error} isPending={d.isPending} onCancel={d.close}
          initial={reminder ? { text: reminder.text, date: reminder.due_date < today ? '' : reminder.due_date } : undefined}
          onSubmit={input => d.run(d.open!, input, d.done)} />
      ) : reminder ? (
        <div className="space-y-3">
          <div className="text-sm">
            <p className="text-neutral-900 break-words">{reminder.text}</p>
            <p className={reminder.due_date < today ? 'font-medium text-status-overdue' : 'font-medium text-neutral-900'}>{reminder.due_date === today ? 'Oggi' : formatDateIT(reminder.due_date)}</p>
          </div>
          <p className="text-sm text-neutral-600">Quel giorno la trovi tra le cose da fare. {who} non lo vede.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={d.isPending} onClick={() => d.run('promemoria_completato', {})}>Fatto</Button>
            <Button variant="ghost" disabled={d.isPending} onClick={() => d.toggle('promemoria_modificato')}>Modifica</Button>
            <Button variant="ghost" disabled={d.isPending} onClick={() => d.run('promemoria_annullato', {})}>Elimina</Button>
          </div>
        </div>
      ) : <Button variant="secondary" onClick={() => d.toggle('promemoria_impostato')}>Imposta un promemoria</Button>}
      {d.error && !editing && <p role="alert" className="mt-3 text-sm text-status-overdue">{d.error}</p>}
    </section>
  )
}
