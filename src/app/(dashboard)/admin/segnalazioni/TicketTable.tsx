'use client'

import { useRouter } from 'next/navigation'
import { useSafeTransition } from '@/lib/use-safe-transition'
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@/components/ui/Table'
import { cn } from '@/lib/cn'
import type { QueueKey, TicketRow } from '@/lib/tickets'
import { QueueBadge } from './QueueBadge'

/** Tutti i testi arrivano già composti dal server: qui non si calcolano date. */
export type TicketTableRow = {
  id: string
  number: number
  title: string
  where: string
  description: string
  queue: QueueKey
  ticket: Pick<TicketRow, 'status' | 'confirmed_at' | 'appointment_date' | 'has_resident'>
  who: string
  next: string | null
  nextLate: boolean
}

export function TicketTable({ rows }: { rows: TicketTableRow[] }) {
  const router = useRouter()
  const [, startTransition] = useSafeTransition()
  const open = (id: string) => startTransition(() => router.push(`/admin/segnalazioni/${id}`))
  return (
    <Table stack="xl">
      <TableHeader>
        <TableHead>Problema</TableHead>
        <TableHead>Dove</TableHead>
        <TableHead>Stato</TableHead>
        <TableHead>Chi interviene</TableHead>
        <TableHead>Prossima azione</TableHead>
      </TableHeader>
      <TableBody>
        {rows.map(r => (
          <TableRow key={r.id} clickable onClick={() => open(r.id)}>
            <TableCell emphasis className="xl:py-3 xl:max-w-xs">
              <span className="block">n. {r.number} · {r.title}</span>
              <span className="block text-xs font-normal text-neutral-500 line-clamp-2 xl:line-clamp-1">{r.description}</span>
            </TableCell>
            <TableCell label="Dove">{r.where}</TableCell>
            <TableCell label="Stato"><QueueBadge queue={r.queue} ticket={r.ticket} /></TableCell>
            <TableCell label="Chi interviene">{r.who}</TableCell>
            <TableCell label="Prossima azione" className={cn(r.nextLate && 'text-status-overdue')}>{r.next ?? '—'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
