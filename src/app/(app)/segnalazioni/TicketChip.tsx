import { ticketStatusView, type TicketStateRow, type TicketTone } from '@/lib/tickets'
import home from '../home.module.css'
import styles from './segnalazioni.module.css'

const TONE: Record<TicketTone, string> = {
  new: home.chipNeutral,
  work: home.chipSoon,
  ask: styles.chipAsk,
  done: home.chipDone,
  off: styles.chipOff,
}

export function TicketChip({ ticket, now }: { ticket: TicketStateRow; now: string }) {
  const { label, tone } = ticketStatusView(ticket, 'residente', now)
  return <span className={`${home.chip} ${TONE[tone]}`}>{label}</span>
}
