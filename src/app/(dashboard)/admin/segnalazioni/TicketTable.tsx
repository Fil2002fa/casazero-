'use client'

import { useRouter } from 'next/navigation'
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@/components/ui/Table'
import { cn } from '@/lib/cn'
import type { QueueKey } from '@/lib/tickets'
import { QueueBadge } from './QueueBadge'

/** Tutti i testi arrivano già composti dal server: qui non si calcolano date. */
export type TicketTableRow = {
  id: string
  number: number
  title: string
  where: string
  description: string
  queue: QueueKey
  /** Com'è finita, solo per le chiuse. */
  closedLabel: string | null
  who: string
  next: string | null
  nextLate: boolean
}

export function TicketTable({ rows }: { rows: TicketTableRow[] }) {
  const router = useRouter()
  return (
    <Table stack="xl">
      <TableHeader>
        <TableHead>Problema</TableHead>
        <TableHead>Dove</TableHead>
        <TableHead>Stato</TableHead>
        <TableHead>Chi va sul posto</TableHead>
        <TableHead>Cosa succede</TableHead>
      </TableHeader>
      <TableBody>
        {rows.map(r => (
          <TableRow key={r.id} clickable onClick={() => router.push(`/admin/segnalazioni/${r.id}`)}>
            <TableCell emphasis className="xl:py-3 xl:max-w-xs">
              <span className="block">n. {r.number} · {r.title}</span>
              <span className="block text-xs font-normal text-neutral-500 line-clamp-2 xl:line-clamp-1">{r.description}</span>
            </TableCell>
            <TableCell label="Dove">{r.where}</TableCell>
            <TableCell label="Stato"><QueueBadge queue={r.queue} closedLabel={r.closedLabel} /></TableCell>
            <TableCell label="Chi va sul posto">{r.who}</TableCell>
            <TableCell label="Cosa succede" className={cn(r.nextLate && 'text-status-overdue')}>{r.next ?? '—'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
