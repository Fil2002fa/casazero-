import { createClient } from '@/lib/supabase/server'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { TICKET_SELECT, canHandle, needsStaff, queueKey, type TicketReminder, type TicketRow } from '@/lib/tickets'
import { nowIT } from '@/lib/ticket-visits'

/**
 * Quante segnalazioni aspettano chi guarda, accanto alla voce di menu. Stessa
 * regola dei contatori della coda. Se la lettura fallisce il numero non compare:
 * un menu non è il posto per un errore, e la pagina della coda lo dice già.
 */
export async function TicketTodoCount({ role }: { role: string }) {
  const supabase = await createClient()
  const { data, error } = await supabase.from('tickets')
    .select(`${TICKET_SELECT}, ticket_reminders(text, due_date)`)
    .in('status', ['nuova', 'in_lavorazione']).limit(1000)
  if (error) {
    console.error('[menu] conteggio segnalazioni fallito', error)
    return null
  }
  const now = nowIT()
  const n = (data as unknown as (TicketRow & { ticket_reminders: unknown })[]).filter(t => canHandle(t, role) && needsStaff(queueKey({ ...t, reminder: normalizeEmbed<TicketReminder>(t.ticket_reminders) }, now))).length
  if (n === 0) return null
  return (
    <span className="min-w-5 text-center text-xs font-medium leading-none px-1.5 py-1 rounded-full bg-status-inprogress text-white">
      {n > 99 ? '99+' : n}<span className="sr-only"> da seguire</span>
    </span>
  )
}
