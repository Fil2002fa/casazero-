import Link from 'next/link'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { formatInstantIT, dayIT, isOpenTicket, relativeDay, residentLines, ticketHeadline, ticketStatusView, ticketTitle, awaitsConfirmation, type TicketRow } from '@/lib/tickets'
import styles from './segnalazioni.module.css'

/** Righe che portano alla segnalazione: cosa succede, cosa ti si chiede, a che punto è. */
export function TicketLinks({ rows, now }: { rows: TicketRow[]; now: string }) {
  return rows.map(t => {
    const { main, ask } = residentLines(t, now)
    const closed = !isOpenTicket(t.status) && !awaitsConfirmation(t)
    return (
      <Link key={t.id} href={`/segnalazioni/${t.id}`} className={styles.ticketRow}>
        <span className={styles.ticketText}>
          <strong>{ticketHeadline(t)}</strong>
          {ask && <span className={styles.ticketAsk}>{ask}</span>}
          {closed
            ? <span>{ticketStatusView(t, 'residente', now).label} {relativeDay(dayIT(t.confirmed_at ?? t.updated_at), now.slice(0, 10))}</span>
            : main && <span>{main}</span>}
        </span>
        <ChevronRight size={17} aria-hidden="true" />
      </Link>
    )
  })
}

/** Accanto al modulo: si leggono lì, senza lasciare quello che si sta scrivendo. */
export function KnownTickets({ rows, now }: { rows: TicketRow[]; now: string }) {
  return rows.map(t => (
    <details key={t.id} className={styles.known}>
      <summary>
        <span className={styles.ticketText}><strong>{ticketHeadline(t)}</strong><span>{ticketStatusView(t, 'residente', now).label}</span></span>
        <ChevronDown size={17} aria-hidden="true" />
      </summary>
      <p>{t.description}</p>
      <p className={styles.tlTime}>{ticketTitle(t)}. Inviata {formatInstantIT(t.created_at)}</p>
      <Link href={`/segnalazioni/${t.id}#aggiorna`} className={styles.secondary}>Aggiungi un aggiornamento</Link>
    </details>
  ))
}
