import type { Metadata } from 'next'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { requireProfile } from '@/lib/auth'
import { TICKET_SELECT, awaitsConfirmation, isOpenTicket, residentTurn, type TicketRow } from '@/lib/tickets'
import { nowIT } from '@/lib/ticket-visits'
import home from '../home.module.css'
import styles from './segnalazioni.module.css'
import { TicketLinks } from './TicketLinks'

export const metadata: Metadata = { title: 'Segnalazioni' }

export default async function SegnalazioniPage() {
  const profile = await requireProfile()
  const supabase = await createClient()
  const { data, error } = await supabase.from('tickets').select(TICKET_SELECT).order('created_at', { ascending: false })
  if (error) console.error('[segnalazioni] lettura elenco fallita', { profileId: profile.id, error })
  const rows = (data ?? []) as TicketRow[]

  // Prima quelle in cui tocca al residente.
  const now = nowIT()
  const active = rows.filter(t => isOpenTicket(t.status) || awaitsConfirmation(t))
    .sort((a, b) => Number(residentTurn(b, now)) - Number(residentTurn(a, now)))
  const closed = rows.filter(t => !active.includes(t))

  return (
    <div className={`${home.home} pb-safe`}>
      <div className={styles.listHead}>
        <h1 className={home.pageTitle}>Segnalazioni</h1>
        <Link href="/segnalazioni/nuova" className={styles.primary}>Segnala un problema</Link>
      </div>

      {error ? (
        <div className={home.empty}><strong>Segnalazioni non disponibili</strong>Non è stato possibile caricarle. Riprova tra poco.</div>
      ) : rows.length === 0 ? (
        <div className={home.empty}><strong>Nessuna segnalazione</strong>Quando ne invii una, qui trovi risposte e visite.</div>
      ) : (
        <>
          {active.length > 0 && <section className={styles.panel} aria-label="Aperte"><h2>Aperte</h2><TicketLinks rows={active} now={now} /></section>}
          {closed.length > 0 && <section className={styles.panel} aria-label="Chiuse"><h2>Chiuse</h2><TicketLinks rows={closed} now={now} /></section>}
        </>
      )}
    </div>
  )
}
