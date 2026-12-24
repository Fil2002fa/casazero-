import { ticketStatusView, type TicketRow, type TicketTone } from '@/lib/tickets'
import home from '../home.module.css'
import styles from './segnalazioni.module.css'

const TONE: Record<TicketTone, string> = {
  new: home.chipNeutral,
  work: home.chipSoon,
  ask: styles.chipAsk,
  done: home.chipDone,
  off: styles.chipOff,
}

export function TicketChip({ ticket }: { ticket: Pick<TicketRow, 'status' | 'confirmed_at' | 'appointment_date' | 'has_resident'> }) {
  const { label, tone } = ticketStatusView(ticket, 'residente')
  return <span className={`${home.chip} ${TONE[tone]}`}>{label}</span>
}
