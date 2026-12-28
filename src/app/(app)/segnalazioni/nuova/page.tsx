import type { Metadata } from 'next'
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireProfile } from '@/lib/auth'
import { TICKET_SELECT, type TicketRow } from '@/lib/tickets'
import { nowIT } from '@/lib/ticket-visits'
import home from '../../home.module.css'
import styles from '../segnalazioni.module.css'
import { KnownTickets } from '../TicketLinks'
import { NewTicketForm } from './NewTicketForm'

export const metadata: Metadata = { title: 'Segnala un problema' }

export default async function NuovaSegnalazionePage() {
  const profile = await requireProfile()
  const { data, error } = await (await createClient())
    .from('tickets').select(TICKET_SELECT).in('status', ['nuova', 'in_lavorazione']).order('created_at', { ascending: false }).limit(4)
  if (error) console.error('[segnalazioni] lettura già segnalati fallita', { profileId: profile.id, error })
  const open = (data ?? []) as TicketRow[]
  return (
    <div className={`${home.home} pb-safe`}>
      <Link href="/" className={styles.back}><ChevronLeft size={17} aria-hidden="true" /> Home</Link>
      <h1 className={home.pageTitle}>Cosa succede?</h1>
      <div className={styles.columns}>
        <div className={styles.main}><NewTicketForm userId={profile.id} /></div>
        <aside className={styles.side}>
          {open.length > 0 && (
            <section className={styles.panel} aria-label="Già segnalati">
              <h2>Già segnalati</h2>
              <p className={styles.panelLead}>Se è uno di questi, aggiungi lì un aggiornamento. Quello che stai scrivendo resta qui.</p>
              <KnownTickets rows={open} now={nowIT()} />
            </section>
          )}
          <section className={styles.panel} aria-label="Dopo l’invio">
            <h2>Dopo l’invio</h2>
            <p className={styles.panelLead}>Chi la segue la legge. Se gli manca un dettaglio te lo chiede, poi fissate la visita. Trovi tutto qui e ti arriva un’email.</p>
          </section>
        </aside>
      </div>
    </div>
  )
}
