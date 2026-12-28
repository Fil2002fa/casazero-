import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/cn'

/** Tutti i testi arrivano già composti: qui non si calcolano date. */
export type TicketTableRow = { id: string; title: string; where: string; state: string; tone: 'late' | 'todo' | 'calm' }

const TONE = { late: 'font-medium text-status-overdue', todo: 'font-medium text-brand-dark', calm: 'text-neutral-600' } as const

/** Una riga per segnalazione: cosa succede, dove, e perché è qui. */
export function TicketTable({ rows, label }: { rows: TicketTableRow[]; label: string }) {
  return (
    <ul aria-label={label} className="bg-surface rounded-xl border border-border divide-y divide-border overflow-hidden">
      {rows.map(r => (
        <li key={r.id}>
          <Link href={`/admin/segnalazioni/${r.id}`} className="flex items-center gap-4 px-4 lg:px-6 py-3.5 hover:bg-background transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-brand-dark/20">
            <span className="flex-1 min-w-0 lg:flex lg:items-center lg:justify-between lg:gap-6">
              <span className="block min-w-0">
                <span className="block text-sm font-medium text-neutral-900 break-words">{r.title}</span>
                <span className="block text-sm text-neutral-600">{r.where}</span>
              </span>
              <span className={cn('block text-sm mt-0.5 lg:mt-0 lg:max-w-xs lg:text-right', TONE[r.tone])}>{r.state}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-neutral-500 flex-shrink-0" strokeWidth={1.6} aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  )
}
