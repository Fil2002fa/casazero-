import { createClient } from '@/lib/supabase/server'
import { canHandle, dayIT, needsStaff, queueKey, type TicketRow } from '@/lib/tickets'

/**
 * Quante segnalazioni aspettano chi guarda, accanto alla voce di menu. Stessa
 * regola dei contatori della coda. Se la lettura fallisce il numero non compare:
 * un menu non è il posto per un errore, e la pagina della coda lo dice già.
 */
export async function TicketTodoCount({ role }: { role: string }) {
  const supabase = await createClient()
  const { data, error } = await supabase.from('tickets')
    .select('status, handler, created_at, confirmed_at, has_resident, appointment_date, appointment_time, next_action, next_action_date')
    .in('status', ['nuova', 'in_lavorazione']).limit(1000)
  if (error) {
    console.error('[menu] conteggio segnalazioni fallito', error)
    return null
  }
  const today = dayIT(new Date().toISOString())
  const n = (data as unknown as TicketRow[]).filter(t => canHandle(t, role) && needsStaff(queueKey(t, today))).length
  if (n === 0) return null
  return (
    <span className="min-w-5 text-center text-xs font-medium leading-none px-1.5 py-1 rounded-full bg-status-inprogress text-white">
      {n > 99 ? '99+' : n}<span className="sr-only"> da seguire</span>
    </span>
  )
}
