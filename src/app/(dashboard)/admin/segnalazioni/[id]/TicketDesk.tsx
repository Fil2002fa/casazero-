'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { closeBlock, type TicketReminder, type TicketRow } from '@/lib/tickets'
import { arrivalLabel, dayLongIT, slotLabel, visitOf, type Slot } from '@/lib/ticket-visits'
import { formatDateIT } from '@/lib/formatDate'
import { ActForm, useAct, type FormAction } from '../ActForm'
import { actOnTicket } from '../actions'

type Desk = Pick<TicketRow, 'id' | 'status' | 'scope' | 'source' | 'has_resident' | 'reopened' | 'assignee_name' | 'next_action' | 'next_action_date'
  | 'visit_state' | 'visit_slots' | 'visit_reply_by' | 'visit_access' | 'appointment_date' | 'appointment_time' | 'appointment_end'>

const CARD = 'bg-surface rounded-xl border border-border p-4 lg:p-6'
const TAG = 'text-xs font-medium'

function useDesk(t: Desk) {
  const [open, setOpen] = useState<FormAction | null>(null)
  const act = useAct((action, input) => actOnTicket({ id: t.id, action, seen: t.visit_state ?? '', ...input }))
  const toggle = (a: FormAction) => { act.clear(); setOpen(open === a ? null : a) }
  const close = () => { act.clear(); setOpen(null) }
  return { ...act, open, toggle, close, done: () => setOpen(null) }
}

/** Una mossa per situazione: in evidenza c'è solo quella che serve adesso. */
export function TicketDesk({ ticket: t, now, suppliers, reopenedNote }: {
  ticket: Desk
  now: string
  suppliers: string[]
  /** Cosa ha scritto il residente riaprendo, e cosa era stato fatto prima. */
  reopenedNote: { why: string | null; before: string | null } | null
}) {
  const d = useDesk(t)
  const today = now.slice(0, 10)
  const visit = visitOf(t, now)
  const common = t.scope === 'parti_comuni'
  const appointment: Slot = { data: t.appointment_date ?? '', dalle: t.appointment_time ?? '', alle: t.appointment_end ?? '' }
  const block = closeBlock(t, now)

  const button = (a: FormAction, label: string, primary = false) => (
    <Button key={a} variant={primary && !d.open ? 'primary' : 'secondary'} aria-expanded={d.open === a} disabled={d.isPending} onClick={() => d.toggle(a)}
      className={d.open === a ? 'border-brand-dark text-brand-dark' : undefined}>{label}</Button>
  )
  const form = (where: FormAction[]) => d.open && where.includes(d.open) && (
    <ActForm key={d.open} action={d.open} today={today} suppliers={suppliers} error={d.error} isPending={d.isPending} onCancel={d.close}
      accessDefault={!common}
      initial={d.open === 'incaricato' ? { text: t.assignee_name ?? '' } : d.open === 'prossima_azione' ? { text: t.next_action ?? '' } : undefined}
      warning={visit === 'confermata' && (d.open === 'orari_proposti' || d.open === 'appuntamento_fissato') ? `La visita di ${slotLabel(appointment)} viene annullata. Il residente è avvisato: avvisa tu chi doveva intervenire.` : null}
      onSubmit={input => d.run(d.open!, input, d.done)} />
  )
  const loose = d.error && !d.open && <p role="alert" className="text-sm text-status-overdue">{d.error}</p>

  if (t.status === 'nuova') {
    return (
      <section className={`${CARD} space-y-4`} aria-label="Cosa fare adesso">
        <div>
          <h2 className="text-lg font-semibold text-text-primary">Nessuno l’ha ancora presa in carico</h2>
          <p className="text-sm text-neutral-500 mt-1">Il residente aspetta una prima risposta.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant={d.open ? 'secondary' : 'primary'} disabled={d.isPending} onClick={() => { d.close(); d.run('presa_in_carico', {}) }}>{d.isPending && !d.open ? 'Salvo…' : 'Prendi in carico'}</Button>
          {button('respinta', 'Non accogliere')}
        </div>
        {form(['respinta'])}
        {loose}
      </section>
    )
  }

  // Senza residente nel portale non c'è nessuno che possa scegliere: si registra soltanto.
  const propose = t.has_resident
  const plan = (first: boolean) => (common || !propose
    ? <>{button('appuntamento_fissato', 'Registra una visita', first)}{propose && button('orari_proposti', 'Proponi orari')}</>
    : <>{button('orari_proposti', 'Proponi orari', first)}{button('appuntamento_fissato', 'Già concordata a voce')}</>)

  const VISIT: Record<typeof visit, { title: string; body?: React.ReactNode; actions: React.ReactNode }> = {
    nessuna: { title: 'Nessuna visita fissata', body: common ? 'Se nessuno deve aprire, basta registrare la visita.' : undefined, actions: plan(true) },
    proposta: {
      title: 'Aspetti la scelta del residente',
      body: <><ul className="list-disc pl-5">{(t.visit_slots ?? []).map(s => <li key={slotLabel(s)}>{slotLabel(s)}</li>)}</ul><p className="mt-1">Risponde entro {dayLongIT(t.visit_reply_by)}. Tieni libere queste fasce.</p></>,
      actions: <>{button('orari_proposti', 'Cambia le fasce')}{button('appuntamento_fissato', 'Concordata a voce')}<Button variant="ghost" disabled={d.isPending} onClick={() => { d.close(); d.run('proposta_ritirata', {}) }}>Ritira la proposta</Button></>,
    },
    proposta_scaduta: {
      title: 'Il residente non ha risposto agli orari',
      body: 'La proposta è scaduta. Riproponi, oppure chiamalo e registra l’accordo.',
      actions: <>{plan(true)}<Button variant="ghost" disabled={d.isPending} onClick={() => { d.close(); d.run('proposta_ritirata', {}) }}>Ritira la proposta</Button></>,
    },
    alternativa: {
      title: 'Il residente chiede un altro orario',
      body: <><p className="text-base font-medium text-neutral-900">{t.visit_slots?.[0] ? slotLabel(t.visit_slots[0]) : ''}</p><p>Controlla che il tecnico sia libero prima di confermare.</p></>,
      actions: <><Button variant={d.open ? 'secondary' : 'primary'} disabled={d.isPending} onClick={() => { d.close(); d.run('alternativa_accettata', { slots: t.visit_slots ?? [] }) }}>{d.isPending && !d.open ? 'Salvo…' : 'Conferma questo orario'}</Button>{button('orari_proposti', 'Proponi altri orari')}</>,
    },
    richiamata: { title: 'Il residente chiede di essere richiamato', body: 'Trovi il suo numero in questa pagina. Dopo la chiamata registra l’accordo.', actions: <>{button('appuntamento_fissato', 'Registra l’accordo', true)}{button('orari_proposti', 'Proponi orari')}</> },
    confermata: {
      title: 'Appuntamento confermato',
      body: <><p className="text-base font-medium text-neutral-900 first-letter:uppercase">{dayLongIT(appointment.data)}, arrivo {arrivalLabel(appointment)}</p><p>{t.visit_access ? 'Serve qualcuno in casa.' : 'Non serve nessuno in casa.'}</p></>,
      actions: <>{t.visit_access && propose ? button('orari_proposti', 'Cambia orario') : button('appuntamento_fissato', 'Cambia orario')}{button('visita_annullata', 'Annulla la visita')}</>,
    },
    da_verificare: {
      title: 'Com’è andata la visita?',
      body: `Era prevista ${slotLabel(appointment)}.`,
      actions: <>{button('risolta', 'Risolto', true)}{button('lavoro_parziale', 'Serve altro lavoro')}{button('visita_saltata', 'Visita saltata')}</>,
    },
    da_riprogrammare: { title: 'Visita da riprogrammare', actions: plan(true) },
  }
  const v = VISIT[visit]
  const visitForms: FormAction[] = ['orari_proposti', 'appuntamento_fissato', 'visita_annullata', 'visita_saltata', 'lavoro_parziale', ...(visit === 'da_verificare' ? ['risolta' as const] : [])]
  const late = t.next_action_date !== null && t.next_action_date < today

  return (
    <section className={`${CARD} space-y-5`} aria-label="Cosa fare adesso">
      {t.reopened && (
        <div className="rounded-lg bg-status-inprogress/8 px-4 py-3 text-sm text-neutral-900">
          <p className="font-medium">Riaperta: il residente dice che il problema c’è ancora</p>
          {reopenedNote?.why && <p className="mt-1 whitespace-pre-line break-words">“{reopenedNote.why}”</p>}
          {reopenedNote?.before && <p className="mt-1 text-neutral-600 whitespace-pre-line break-words">Intervento precedente: {reopenedNote.before}</p>}
        </div>
      )}

      {t.has_resident && <p className={`${TAG} text-brand-dark`}>Il residente vede questa parte</p>}

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-text-primary">{v.title}</h2>
        {v.body && <div className="text-sm text-neutral-600 space-y-1">{v.body}</div>}
        <div className="flex flex-wrap gap-2">{v.actions}</div>
        {form(visitForms)}
      </div>

      <div className="border-t border-border pt-5 space-y-3">
        <h3 className="text-sm font-medium text-neutral-900">Chi interviene</h3>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-sm text-neutral-600">{t.assignee_name ?? 'Non ancora indicato'}</p>
          {button('incaricato', t.assignee_name ? 'Cambia' : 'Indica chi interviene')}
        </div>
        {form(['incaricato'])}
      </div>

      {t.has_resident && (
        <div className="border-t border-border pt-5 space-y-3">
          <h3 className="text-sm font-medium text-neutral-900">Aggiornamento al residente</h3>
          <p className={`text-sm break-words ${late ? 'text-status-overdue' : 'text-neutral-600'}`}>
            {t.next_action && t.next_action_date
              ? `${late ? 'In ritardo. ' : ''}Hai promesso una novità entro ${dayLongIT(t.next_action_date)} su: ${t.next_action}`
              : 'Nessun aggiornamento promesso.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {button('aggiornamento', 'Invia una novità')}
            {button('prossima_azione', t.next_action ? 'Cambia la data promessa' : 'Prometti un aggiornamento')}
          </div>
          {form(['aggiornamento', 'prossima_azione'])}
        </div>
      )}

      {visit !== 'da_verificare' && (
        <div className="border-t border-border pt-5 space-y-3">
          <h3 className="text-sm font-medium text-neutral-900">Chiudere la segnalazione</h3>
          {block ? <p className="text-sm text-neutral-600">{block}</p> : (
            <>
              <div className="flex flex-wrap gap-2">{button('risolta', 'Risolto senza visita')}{button('respinta', 'Non accogliere')}</div>
              {form(['risolta', 'respinta'])}
            </>
          )}
        </div>
      )}
      {loose}
    </section>
  )
}

/** Uno solo, privato. Si modifica, si completa, si annulla. */
export function ReminderBox({ ticket: t, now, reminder }: { ticket: Desk; now: string; reminder: TicketReminder | null }) {
  const d = useDesk(t)
  const today = now.slice(0, 10)
  const editing = d.open === 'promemoria_modificato' || d.open === 'promemoria_impostato'
  return (
    <section className={CARD} aria-label="Promemoria interno">
      <h2 className="text-sm font-medium text-neutral-900">Promemoria interno</h2>
      <p className={`${TAG} text-neutral-500 mt-0.5 mb-3`}>Lo vedi solo tu e chi lavora con te</p>
      {editing ? (
        <ActForm key={d.open} action={d.open!} today={today} error={d.error} isPending={d.isPending} onCancel={d.close}
          initial={reminder ? { text: reminder.text, date: reminder.due_date < today ? '' : reminder.due_date } : undefined}
          onSubmit={input => d.run(d.open!, input, d.done)} />
      ) : reminder ? (
        <div className="space-y-3">
          <div className="text-sm">
            <p className={reminder.due_date < today ? 'font-medium text-status-overdue' : 'font-medium text-neutral-900'}>{reminder.due_date === today ? 'Oggi' : formatDateIT(reminder.due_date)}</p>
            <p className="text-neutral-900 break-words">{reminder.text}</p>
          </div>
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
