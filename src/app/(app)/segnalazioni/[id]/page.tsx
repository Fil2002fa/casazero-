import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Check, ChevronLeft } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireProfile } from '@/lib/auth'
import { formatDateIT } from '@/lib/formatDate'
import { loadTicket } from '@/lib/tickets.server'
import {
  HANDLER_LABELS, TICKET_SCOPE_LABELS, awaitsConfirmation, formatInstantIT, nextStep, residentEvents, ticketEventView, ticketTitle,
} from '@/lib/tickets'
import home from '../../home.module.css'
import styles from '../segnalazioni.module.css'
import { TicketChip } from '../TicketChip'
import { AnswerForm } from './AnswerForm'

export const metadata: Metadata = { title: 'Segnalazione' }

export default async function SegnalazionePage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ inviata?: string }>
}) {
  await requireProfile()
  const [{ id }, { inviata }] = await Promise.all([params, searchParams])
  const detail = await loadTicket(await createClient(), id)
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

  const { ticket: t, photos, photosMissing } = detail
  const events = residentEvents(detail.events)
  const step = nextStep(t)
  const who = t.assignee_name ?? null
  const closing = t.status === 'respinta' || (t.status === 'risolta' && !awaitsConfirmation(t))

  return (
    <div className={`${home.home} pb-safe`}>
      {back}
      <h1 className={home.pageTitle}>{ticketTitle(t)}</h1>
      <div className={styles.head}>
        <TicketChip ticket={t} />
        <span>n. {t.number} · {TICKET_SCOPE_LABELS[t.scope]}</span>
      </div>

      {inviata === '1' && t.status === 'nuova' && (
        <div className={home.resCard} role="status" style={{ padding: '13px 16px', display: 'flex', gap: 10, alignItems: 'center' }}>
          <Check size={18} aria-hidden="true" color="#32765e" />
          <span>Inviata. {t.handler === 'impresa' ? 'L’impresa' : 'L’amministratore'} la trova nel suo portale e ti risponde qui.</span>
        </div>
      )}

      {awaitsConfirmation(t) && <AnswerForm id={t.id} reply={t.reply} />}

      {(t.status === 'nuova' || t.status === 'in_lavorazione') && (
        <section className={styles.step} aria-label="Prossimo passo">
          <p className={styles.stepLabel}>{step ? 'Prossimo passo' : 'A che punto siamo'}</p>
          <p className={styles.stepTitle}>
            {step ? step.text : t.status === 'nuova' ? 'In attesa di una prima risposta' : 'Presa in carico, senza ancora una data'}
          </p>
          <p className={styles.stepWho}>
            {[step ? formatDateIT(step.date) : null, who ? `Interviene: ${who}` : `La segue: ${HANDLER_LABELS[t.handler].toLowerCase()}`].filter(Boolean).join(' · ')}
          </p>
        </section>
      )}

      {closing && t.reply && (
        <section className={styles.box}>
          <p className={styles.boxTitle}>{t.status === 'respinta' ? 'Perché non è stata accolta' : 'Cosa è stato fatto'}</p>
          <p>{t.reply}</p>
        </section>
      )}

      <section className={styles.box}>
        <p className={styles.boxTitle}>La tua descrizione</p>
        <p>{t.description}</p>
        {photos.length > 0 && (
          <div className={styles.photos}>
            {photos.map((url, i) => (
              <a key={url} href={url} target="_blank" rel="noreferrer" className={styles.photo} aria-label={`Apri la foto ${i + 1}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- indirizzo firmato a tempo, non ottimizzabile */}
                <img src={url} alt="" loading="lazy" />
              </a>
            ))}
          </div>
        )}
        {photosMissing && <p className={styles.note}>Alcune foto non si caricano in questo momento.</p>}
      </section>

      <section aria-label="Storico">
        <div className={home.sectionHeader}><h2 className={home.sectionTitle}>Storico</h2></div>
        <ol className={styles.timeline}>
          {events.map(e => {
            const view = ticketEventView(e)
            return (
              <li key={e.id}>
                <div className={styles.tlTitle}>{view.title}</div>
                {view.detail && <div className={styles.tlDetail}>{view.detail}</div>}
                <div className={styles.tlTime}>{formatInstantIT(e.created_at)}{e.actor_name ? ` · ${e.actor_name}` : ''}</div>
              </li>
            )
          })}
        </ol>
      </section>
      {t.status === 'respinta' && (
        <Link href="/segnalazioni/nuova" className={styles.secondary} style={{ marginTop: 22 }}>Invia una nuova segnalazione</Link>
      )}
    </div>
  )
}
