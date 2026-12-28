'use client'

import { useState } from 'react'
import { Phone } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { whatsappNumber, whatsappUrl } from '@/lib/supplier-message'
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
export function TicketDesk({ ticket: t, now, suppliers, contact, supplier, hasReminder, reopenedNote }: {
  ticket: Desk
  now: string
  suppliers: string[]
  contact: { name: string | null; phone: string | null } | null
  /** Messaggio già scritto per chi va sul posto, e il suo numero se lo conosciamo. */
  supplier: { phone: string | null; message: string } | null
  hasReminder: boolean
  /** Cosa ha scritto il residente riaprendo, e cosa era stato fatto prima. */
  reopenedNote: { why: string | null; before: string | null } | null
}) {
  const d = useDesk(t)
  const today = now.slice(0, 10)
  const visit = visitOf(t, now)
  const common = t.scope === 'parti_comuni'
  const appointment: Slot = { data: t.appointment_date ?? '', dalle: t.appointment_time ?? '', alle: t.appointment_end ?? '' }
  const block = closeBlock(t, now)
  const recheck: FormAction = hasReminder ? 'promemoria_modificato' : 'promemoria_impostato'
  // Gli orari già proposti si correggono, non si riscrivono. Quelli passati non valgono più.
  const proposed = visit === 'proposta' || visit === 'proposta_scaduta' ? (t.visit_slots ?? []).filter(s => s.data > today) : []
  const firstName = contact?.name?.trim().split(/\s+/)[0] ?? 'il residente'

  const button = (a: FormAction, label: string, primary = false) => (
    <Button key={a} variant={primary && !d.open ? 'primary' : 'secondary'} aria-expanded={d.open === a} disabled={d.isPending} onClick={() => d.toggle(a)}
      className={d.open === a ? 'border-brand-dark text-brand-dark' : undefined}>{label}</Button>
  )
  const call = contact?.phone && (
    <a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`} className={buttonVariants('secondary')}>
      <Phone className="w-4 h-4 mr-2" strokeWidth={1.6} aria-hidden="true" />Chiama {firstName}
    </a>
  )
  const initial = (a: FormAction) => {
    switch (a) {
      case 'incaricato': return { text: t.assignee_name ?? '' }
      case 'orari_proposti': return { slots: proposed }
      case recheck: return { text: `Controllare se ${t.assignee_name ?? 'la ditta'} ha fissato la visita`.slice(0, 120) }
      default: return undefined
    }
  }
  const form = (where: FormAction[]) => d.open && where.includes(d.open) && (
    <ActForm key={`form-${d.open}`} action={d.open} today={today} suppliers={suppliers} error={d.error} isPending={d.isPending} onCancel={d.close}
      accessDefault={!common} initial={initial(d.open)}
      warning={visit === 'confermata' && (d.open === 'orari_proposti' || d.open === 'appuntamento_fissato') ? `La visita di ${slotLabel(appointment)} viene annullata. Il residente è avvisato: avvisa tu chi doveva andare.` : null}
      onSubmit={input => d.run(d.open!, input, d.done)} />
  )
  const loose = d.error && !d.open && <p role="alert" className="text-sm text-status-overdue">{d.error}</p>

  if (t.status === 'nuova') {
    return (
      <section className={`${CARD} space-y-4`} aria-label="Cosa fare adesso">
        <div>
          <h2 className="text-lg font-semibold text-text-primary">Nessuno l’ha ancora presa in carico</h2>
          <p className="text-sm text-neutral-500 mt-1">{t.has_resident ? 'Il residente aspetta una prima risposta. Prendendola in carico gli dici che la segui tu.' : 'Prendila in carico per decidere il prossimo passo.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={d.isPending} onClick={() => d.run('presa_in_carico', {})}>{d.isPending ? 'Salvo…' : 'Prendi in carico'}</Button>
          {call}
        </div>
        {loose}
      </section>
    )
  }

  // Senza residente nel portale non c'è nessuno che possa scegliere: si segna soltanto.
  const propose = t.has_resident
  const plan = <>{button('appuntamento_fissato', 'Segna la visita', true)}{propose && button('orari_proposti', 'Fagli scegliere l’orario')}{button(recheck, 'Lo chiama la ditta')}</>
  const agree = contact?.phone ? `Chiama ${firstName}, mettetevi d’accordo e segna qui il giorno.` : 'Mettetevi d’accordo e segna qui il giorno.'

  const VISIT: Record<typeof visit, { title: string; body?: React.ReactNode; actions: React.ReactNode }> = {
    nessuna: { title: 'Quando si va a vedere?', body: common ? 'Se nessuno deve aprire, basta segnare il giorno.' : agree, actions: plan },
    proposta: {
      title: 'Aspetti la scelta del residente',
      body: <><ul className="list-disc pl-5">{(t.visit_slots ?? []).map(s => <li key={slotLabel(s)}>{slotLabel(s)}</li>)}</ul><p className="mt-1">Risponde entro {dayLongIT(t.visit_reply_by)}. Tieni liberi questi orari.</p></>,
      actions: <>{button('orari_proposti', 'Cambia gli orari')}{button('appuntamento_fissato', 'Segna la visita')}<Button variant="ghost" disabled={d.isPending} onClick={() => { d.close(); d.run('proposta_ritirata', {}) }}>Ritira la proposta</Button></>,
    },
    proposta_scaduta: {
      title: 'Il residente non ha risposto agli orari',
      body: agree,
      actions: <>{button('appuntamento_fissato', 'Segna la visita', true)}{button('orari_proposti', 'Proponi altri orari')}<Button variant="ghost" disabled={d.isPending} onClick={() => { d.close(); d.run('proposta_ritirata', {}) }}>Ritira la proposta</Button></>,
    },
    alternativa: {
      title: 'Il residente chiede un altro orario',
      body: <><p className="text-base font-medium text-neutral-900">{t.visit_slots?.[0] ? slotLabel(t.visit_slots[0]) : ''}</p><p>Controlla che chi va sia libero, poi conferma.</p></>,
      actions: <><Button variant={d.open ? 'secondary' : 'primary'} disabled={d.isPending} onClick={() => { d.close(); d.run('alternativa_accettata', { slots: t.visit_slots ?? [] }) }}>{d.isPending && !d.open ? 'Salvo…' : 'Conferma questo orario'}</Button>{button('orari_proposti', 'Proponi altri orari')}</>,
    },
    richiamata: { title: 'Il residente chiede di essere richiamato', body: agree, actions: <>{button('appuntamento_fissato', 'Segna la visita', true)}{button('orari_proposti', 'Fagli scegliere l’orario')}</> },
    confermata: {
      title: 'Appuntamento confermato',
      body: <><p className="text-base font-medium text-neutral-900 first-letter:uppercase">{dayLongIT(appointment.data)}, arrivo {arrivalLabel(appointment)}</p><p>{t.visit_access ? 'Serve qualcuno in casa.' : 'Non serve nessuno in casa.'}</p></>,
      actions: <>{button('appuntamento_fissato', 'Cambia orario')}{button('visita_annullata', 'Annulla la visita')}</>,
    },
    da_verificare: {
      title: 'Com’è andata la visita?',
      body: `Era prevista ${slotLabel(appointment)}.`,
      actions: <>{button('risolta', 'Risolto', true)}{button('lavoro_parziale', 'Serve un’altra visita')}{button('visita_saltata', 'Non si è fatta')}</>,
    },
    da_riprogrammare: { title: 'Visita da riprogrammare', body: agree, actions: plan },
  }
  const v = VISIT[visit]
  const visitForms: FormAction[] = ['orari_proposti', 'appuntamento_fissato', 'visita_annullata', 'visita_saltata', 'lavoro_parziale', recheck, ...(visit === 'da_verificare' ? ['risolta' as const] : [])]
  // Chiamare serve finché non c'è un giorno fissato.
  const calling = visit !== 'confermata' && visit !== 'da_verificare' && visit !== 'alternativa'

  return (
    <section className={`${CARD} space-y-5`} aria-label="Cosa fare adesso">
      {t.reopened && (
        <div className="rounded-lg bg-status-inprogress/8 px-4 py-3 text-sm text-neutral-900">
          <p className="font-medium">Riaperta: il residente dice che il problema c’è ancora</p>
          {reopenedNote?.why && <p className="mt-1 whitespace-pre-line break-words">“{reopenedNote.why}”</p>}
          {reopenedNote?.before && <p className="mt-1 text-neutral-600 whitespace-pre-line break-words">Intervento precedente: {reopenedNote.before}</p>}
        </div>
      )}

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-text-primary">{v.title}</h2>
        {v.body && <div className="text-sm text-neutral-600 space-y-1">{v.body}</div>}
        <div className="flex flex-wrap gap-2">{v.actions}{calling && call}</div>
        {form(visitForms)}
      </div>

      <div className="border-t border-border pt-5 space-y-3">
        <h3 className="text-sm font-medium text-neutral-900">Chi va sul posto</h3>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-sm text-neutral-600">{t.assignee_name ?? 'Non ancora indicato'}</p>
          {button('incaricato', t.assignee_name ? 'Cambia' : 'Indica chi va')}
        </div>
        {form(['incaricato'])}
        {visit === 'confermata' && t.assignee_name && supplier && <SupplierNotice name={t.assignee_name} {...supplier} />}
      </div>

      {t.has_resident && (
        <div className="border-t border-border pt-5 space-y-3">
          {t.next_action && t.next_action_date && (
            <p className={`text-sm break-words ${t.next_action_date < today ? 'text-status-overdue' : 'text-neutral-600'}`}>
              {t.next_action_date < today ? 'In ritardo. ' : ''}Avevi promesso una novità entro {dayLongIT(t.next_action_date)} su: {t.next_action}
            </p>
          )}
          {button('aggiornamento', 'Scrivi al residente')}
          {form(['aggiornamento'])}
        </div>
      )}

      {visit !== 'da_verificare' && (
        <details className="group border-t border-border pt-3">
          <summary className="flex items-center min-h-11 lg:min-h-9 w-fit cursor-pointer rounded text-sm text-neutral-600 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-dark/20">Chiudi senza visita</summary>
          <div className="space-y-3 pt-2">
            {block ? <p className="text-sm text-neutral-600">{block}</p> : (
              <>
                <div className="flex flex-wrap gap-2">{button('risolta', 'Risolto a distanza')}{button('respinta', 'Non serve intervenire')}</div>
                {form(['risolta', 'respinta'])}
              </>
            )}
          </div>
        </details>
      )}
      {loose}
    </section>
  )
}

/** Avvisare chi va: il testo è pronto, lo manda una persona. CasaZero non sa se è partito. */
function SupplierNotice({ name, phone, message }: { name: string; phone: string | null; message: string }) {
  const { showToast } = useToast()
  const direct = whatsappNumber(phone) !== null
  async function copy() {
    try {
      await navigator.clipboard.writeText(message)
      showToast('success', 'Testo copiato.')
    } catch (err) {
      console.error('[segnalazioni] copia non riuscita', err)
      showToast('error', 'Non si è copiato: selezionalo a mano.')
    }
  }
  return (
    <div className="rounded-xl border border-border bg-background p-4 space-y-3">
      <p className="text-sm font-medium text-neutral-900">Avvisa {name}</p>
      <p className="text-sm text-neutral-900 whitespace-pre-line break-words">{message}</p>
      <div className="flex flex-wrap gap-2">
        <a href={whatsappUrl(phone, message)} target="_blank" rel="noreferrer" className={buttonVariants('primary')}>Apri WhatsApp</a>
        <Button variant="secondary" onClick={copy}>Copia il testo</Button>
        {phone && <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className={buttonVariants('secondary')}><Phone className="w-4 h-4 mr-2" strokeWidth={1.6} aria-hidden="true" />Chiama</a>}
      </div>
      <p className="text-xs text-neutral-500">{direct ? 'Si apre la chat con il testo già scritto. L’invio lo fai tu.' : 'Non c’è un cellulare salvato: in WhatsApp scegli tu il contatto. L’invio lo fai tu.'}</p>
    </div>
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
