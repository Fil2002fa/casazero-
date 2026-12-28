import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { dayIT, isOpenTicket, relativeDay, residentLines, ticketHeadline, ticketStatusView, awaitsConfirmation, type TicketRow } from '@/lib/tickets'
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
