import Link from 'next/link'
import { cn } from '@/lib/cn'

/** Tutti i testi arrivano già composti: qui non si calcolano date. */
export type TicketTableRow = {
  id: string; title: string; residence: string; home: string
  state: string; tone: 'late' | 'todo' | 'calm'
  /** Appunto privato di chi segue, a parte dallo stato. */
  reminder: { day: string; text: string; late: boolean } | null
}

const TONE = { late: 'font-semibold text-status-overdue', todo: 'font-semibold text-brand-dark', calm: 'text-neutral-700' } as const
const HEAD = 'px-6 py-3 text-sm font-medium text-neutral-600'
const CELL = 'block lg:table-cell px-4 lg:px-6 lg:py-4 align-top'

/** Una riga per segnalazione. Da telefono le colonne si leggono una sotto l'altra. */
export function TicketTable({ rows, label, reminders = false }: { rows: TicketTableRow[]; label: string; reminders?: boolean }) {
  return (
    <div className="bg-surface rounded-xl border border-border overflow-hidden">
      <table aria-label={label} className="block lg:table lg:table-fixed w-full text-left text-[15px] leading-normal">
        <thead className="hidden lg:table-header-group border-b border-border">
          <tr>
            <th scope="col" className={HEAD}>Problema</th>
            <th scope="col" className={cn(HEAD, 'w-[24%]')}>Casa</th>
            <th scope="col" className={cn(HEAD, 'w-[25%]')}>A che punto è</th>
            {reminders && <th scope="col" className={cn(HEAD, 'w-[19%]')}>Promemoria</th>}
          </tr>
        </thead>
        <tbody className="block lg:table-row-group divide-y divide-border">
          {rows.map(r => (
            // Il link del titolo copre tutta la riga: si clicca dove si vuole, si legge una volta sola.
            <tr key={r.id} className="relative block lg:table-row py-3.5 lg:py-0 hover:bg-background transition-colors focus-within:bg-background">
              <th scope="row" className={cn(CELL, 'font-medium text-base text-neutral-900 break-words')}>
                <Link href={`/admin/segnalazioni/${r.id}`} className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-3 focus-visible:after:ring-inset focus-visible:after:ring-brand-dark/30">{r.title}</Link>
              </th>
              <td className={cn(CELL, 'text-neutral-600')}><span className="lg:block lg:text-neutral-900">{r.residence}</span><span className="lg:hidden">, </span><span className="lg:block">{r.home}</span></td>
              <td className={cn(CELL, 'mt-1 lg:mt-0', TONE[r.tone])}>{r.state}</td>
              {reminders && (
                <td className={cn(CELL, !r.reminder && 'hidden')}>
                  {r.reminder ? (
                    <>
                      <span className="lg:hidden text-neutral-600">Promemoria: </span>
                      <span className={cn('font-medium lg:block', r.reminder.late ? 'text-status-overdue' : 'text-neutral-900')}>{r.reminder.day}</span>
                      <span className="lg:hidden">, </span><span className="text-neutral-600 break-words">{r.reminder.text}</span>
                    </>
                  ) : <span className="text-neutral-500">Nessuno</span>}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
