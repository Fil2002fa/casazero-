import { createClient } from '@/lib/supabase/server'
import { TICKET_SELECT, residentTurn, type TicketRow } from '@/lib/tickets'
import { nowIT } from '@/lib/ticket-visits'
import styles from './BottomNav.module.css'

/**
 * Quante segnalazioni aspettano una risposta di chi abita, accanto alla voce di
 * menu. Stessa regola della Home (residentTurn). Se la lettura fallisce il numero
 * non compare: un menu non è il posto per un errore, la pagina lo dice già.
 */
export async function ResidentTurnCount() {
  const { data, error } = await (await createClient()).from('tickets').select(TICKET_SELECT).in('status', ['in_lavorazione', 'risolta']).is('confirmed_at', null).limit(50)
  if (error) {
    console.error('[menu] conteggio segnalazioni del residente fallito', error)
    return null
  }
  const now = nowIT()
  const n = (data as TicketRow[]).filter(t => residentTurn(t, now)).length
  return n === 0 ? null : <span className={styles.count}>{n}<span className="sr-only"> da rispondere</span></span>
}
