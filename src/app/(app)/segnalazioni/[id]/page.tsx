import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireProfile } from '@/lib/auth'
import { loadTicket } from '@/lib/tickets.server'
import { awaitsConfirmation, firstName, formatInstantIT, isOpenTicket, residentEvents, ticketEventView, ticketHeadline, ticketStatusView, ticketTitle } from '@/lib/tickets'
import { dayLongIT, nowIT, slotLabel, visitOf } from '@/lib/ticket-visits'
import home from '../../home.module.css'
import styles from '../segnalazioni.module.css'
import { handlerWords } from '../handler.server'
import { SentPhotos } from '../TicketPhotos'
import { AnswerForm } from './AnswerForm'
import { QuestionCard, UpdateForm } from './ReplyForms'
import { ChooseSlot, VisitCard } from './VisitCard'

export const metadata: Metadata = { title: 'Segnalazione' }

export default async function SegnalazionePage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ inviata?: string }>
}) {
  const profile = await requireProfile()
  const [{ id }, { inviata }] = await Promise.all([params, searchParams])
  const supabase = await createClient()
  const detail = await loadTicket(supabase, id)
  if (detail === null) notFound()

  const back = <Link href="/segnalazioni" className={styles.back}><ChevronLeft size={17} aria-hidden="true" /> Segnalazioni</Link>
  if (detail === 'error') {
    return (
      <div className={`${home.home} pb-safe`}>
        {back}
        <div className={home.empty}><strong>Segnalazione non disponibile</strong>Non è stato possibile caricarla. Riprova tra poco.</div>
      </div>
    )
  }

  const { ticket: t, photos, eventPhotos, photosMissing } = detail
  const { who, inline, comes } = await handlerWords(supabase, profile.builder_id, t.handler)
  const events = residentEvents(detail.events)
  const now = nowIT()
  const visit = visitOf(t, now)
  const open = isOpenTicket(t.status)
  const hasVisit = t.status === 'in_lavorazione' && (visit === 'confermata' || visit === 'da_verificare')
  const late = t.next_action_date !== null && t.next_action_date < now.slice(0, 10)
  const closing = t.status === 'respinta' || (t.status === 'risolta' && !awaitsConfirmation(t))

  // A chi tocca, quando non c'è una visita fissata né un orario da scegliere.
  const wait: { title: string; text: string; link?: string } | null = !open || hasVisit || visit === 'proposta' ? null
    : t.status === 'nuova' ? { title: inviata === '1' ? 'Segnalazione inviata' : 'In attesa di una prima risposta', text: `${who} la legge e ti risponde qui. Quando c’è una novità la trovi nella Home e ti arriva un’email.` }
    : visit === 'alternativa' ? { title: 'Richiesta inviata', text: `Hai chiesto ${t.visit_slots?.[0] ? slotLabel(t.visit_slots[0]) : 'un altro orario'}. Non è ancora confermato: aspetta la risposta.`, link: 'Cambia la richiesta' }
    : visit === 'proposta_scaduta' ? { title: 'Gli orari proposti sono scaduti', text: `${who} te ne propone altri. Se vuoi, proponi tu un orario.`, link: 'Proponi un orario' }
    : visit === 'da_riprogrammare' ? { title: 'Visita da riprogrammare', text: `${who} ti propone un nuovo orario.` }
    : t.question ? null
    : { title: t.reopened ? 'Segnalazione riaperta' : 'Presa in carico', text: `${t.reopened ? `Abbiamo avvisato ${inline}.` : `Se ne occupa ${inline}.`} Per ora non devi fare altro.` }

  return (
    <div className={`${home.home} pb-safe`}>
      {back}
      <h1 className={`${home.pageTitle} ${styles.long}`}>{ticketHeadline(t)}</h1>
      <p className={styles.head}>{ticketTitle(t)}. La segue {inline}. Segnalazione n. {t.number}</p>

      <div className={styles.columns}>
        {hasVisit && <div className={styles.sideTop}><VisitCard ticket={t} now={now} comes={comes} /></div>}

        <div className={styles.main}>
          {awaitsConfirmation(t) && <AnswerForm id={t.id} reply={t.reply} />}
          {open && t.question && <QuestionCard key={t.question_at} id={t.id} question={t.question} by={firstName(t.question_by) ?? who} />}
          {t.status === 'in_lavorazione' && visit === 'proposta' && <ChooseSlot key={t.updated_at} ticket={t} />}
          {hasVisit && t.change_slot && (
            <section className={styles.pending} aria-label="Cambio richiesto">
              <p className={styles.boxTitle}>Cambio richiesto</p>
              <p>Hai chiesto {slotLabel(t.change_slot)}. Non è ancora confermato: fino ad allora vale la visita fissata.</p>
            </section>
          )}
          {wait && (
            <section className={styles.step} role={inviata === '1' ? 'status' : undefined} aria-label="A che punto siamo">
              <p className={styles.stepTitle}>{wait.title}</p>
              <p className={styles.stepWho}>{wait.text}</p>
              {wait.link && <Link href={`/segnalazioni/${t.id}/orario`} className={styles.onDark}>{wait.link}</Link>}
            </section>
          )}
          {open && t.next_action && t.next_action_date && (
            <section className={styles.box} aria-label="Prossimo aggiornamento">
              <p className={styles.boxTitle}>Prossimo aggiornamento</p>
              <p>
                {late ? <span className={styles.late}>In ritardo. Era previsto entro {dayLongIT(t.next_action_date)}: </span> : `Entro ${dayLongIT(t.next_action_date)} ti scriviamo una novità su: `}
                {t.next_action}
              </p>
            </section>
          )}
          {closing && (
            <section className={styles.box} aria-label="Com’è finita">
              <p className={styles.boxTitle}>{ticketStatusView(t, 'residente', now).label}</p>
              {t.reply && <p>{t.reply}</p>}
            </section>
          )}
          {open && <UpdateForm id={t.id} hasVisit={hasVisit} who={who} />}

          <section className={styles.box} aria-label="Cosa è successo finora">
            <p className={styles.boxTitle}>Cosa è successo finora</p>
            <ol className={styles.timeline}>
              {[...events].reverse().map(e => {
                const view = ticketEventView(e, 'residente')
                return (
                  <li key={e.id}>
                    <div className={styles.tlTitle}>{view.title}</div>
                    {view.detail && <div className={styles.tlDetail}>{view.detail}</div>}
                    <SentPhotos urls={eventPhotos[e.id] ?? []} />
                    <div className={styles.tlTime}>{formatInstantIT(e.created_at)}</div>
                  </li>
                )
              })}
            </ol>
          </section>
          {t.status === 'respinta' && <Link href="/segnalazioni/nuova" className={styles.secondary}>Invia una nuova segnalazione</Link>}
        </div>

        <aside className={styles.side}>
          <section className={styles.box} aria-label="Il problema">
            <p className={styles.boxTitle}>Il problema</p>
            <p>{t.description}</p>
            <SentPhotos urls={photos} />
            {photosMissing && <p className={styles.note}>Alcune foto non si caricano in questo momento.</p>}
          </section>
        </aside>
      </div>
    </div>
  )
}
