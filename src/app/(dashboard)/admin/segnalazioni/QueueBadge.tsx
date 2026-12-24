import { PILL_BASE } from '@/components/ui/Badge'
import { cn } from '@/lib/cn'
import { QUEUE_LABELS, ticketStatusView, type QueueKey, type TicketRow } from '@/lib/tickets'

const STYLES: Record<QueueKey, string> = {
  in_ritardo:    'bg-status-overdue/8 text-status-overdue',
  da_prendere:   'bg-status-inprogress/8 text-status-inprogress',
  senza_azione:  'bg-status-inprogress/8 text-status-inprogress',
  in_corso:      'bg-neutral-600/7 text-neutral-600',
  da_confermare: 'bg-neutral-600/7 text-neutral-600',
  chiuse:        'bg-brand-dark/8 text-brand-dark',
}

/** Il gruppo della coda. Per le chiuse dice com'è finita. */
export function QueueBadge({ queue, ticket }: { queue: QueueKey; ticket: Pick<TicketRow, 'status' | 'confirmed_at' | 'appointment_date' | 'has_resident'> }) {
  return (
    <span className={cn(PILL_BASE, STYLES[queue])}>
      {queue === 'chiuse' ? ticketStatusView(ticket, 'impresa').label : QUEUE_LABELS[queue]}
    </span>
  )
}
