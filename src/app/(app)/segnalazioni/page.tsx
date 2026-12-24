import type { Metadata } from 'next'
import Link from 'next/link'
import { ChevronRight, MessageSquareWarning, Plus } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireProfile } from '@/lib/auth'
import { formatDateIT } from '@/lib/formatDate'
import { TICKET_SELECT, awaitsConfirmation, dayIT, isOpenTicket, nextStep, ticketTitle, type TicketRow } from '@/lib/tickets'
import home from '../home.module.css'
import styles from './segnalazioni.module.css'
import { TicketChip } from './TicketChip'

export const metadata: Metadata = { title: 'Segnalazioni' }

function TicketList({ rows }: { rows: TicketRow[] }) {
  return (
    <div className={home.listCard}>
      {rows.map(t => {
        const step = nextStep(t)
        return (
          <Link key={t.id} href={`/segnalazioni/${t.id}`} className={home.listRow}>
            <div className={home.lrBody}>
              <div className={home.lrTitle}>{ticketTitle(t)}</div>
              <div className={`${home.lrSub} ${home.lrClamp}`}>{step ? `${step.text}, ${formatDateIT(step.date)}` : t.description}</div>
              <div className={home.pillRow} style={{ marginTop: 8, alignItems: 'center' }}>
                <TicketChip ticket={t} />
                <span className={home.lrSub} style={{ marginTop: 0 }}>n. {t.number} · {formatDateIT(dayIT(t.created_at))}</span>
              </div>
            </div>
            <ChevronRight size={16} className={home.arrow} aria-hidden="true" />
          </Link>
        )
      })}
    </div>
  )
}

export default async function SegnalazioniPage() {
  const profile = await requireProfile()
  const supabase = await createClient()
  const { data, error } = await supabase.from('tickets').select(TICKET_SELECT).order('created_at', { ascending: false })
  if (error) console.error('[segnalazioni] lettura elenco fallita', { profileId: profile.id, error })
  const rows = (data ?? []) as TicketRow[]

  // Un elenco solo, diviso in due: "serve qualcosa" e "finite".
  const active = rows.filter(t => isOpenTicket(t.status) || awaitsConfirmation(t))
    .sort((a, b) => Number(awaitsConfirmation(b)) - Number(awaitsConfirmation(a)))
  const closed = rows.filter(t => !active.includes(t))

  return (
    <div className={`${home.home} pb-safe`}>
      <h1 className={home.pageTitle}>Segnalazioni<span>.</span></h1>
      <p className={home.lead}>Qualcosa non va? Scrivilo qui. Vedi sempre chi se ne occupa e quando.</p>
      <Link href="/segnalazioni/nuova" className={styles.primary}><Plus size={18} aria-hidden="true" /> Segnala un problema</Link>

      {error ? (
        <div className={home.empty} style={{ marginTop: 22 }}>
          <strong>Segnalazioni non disponibili</strong>
          Non è stato possibile caricarle. Riprova tra poco.
        </div>
      ) : rows.length === 0 ? (
        <div className={home.empty} style={{ marginTop: 22 }}>
          <MessageSquareWarning size={24} strokeWidth={1.5} aria-hidden="true" style={{ margin: '0 auto 8px' }} />
          <strong>Nessuna segnalazione</strong>
          Quando ne invii una, qui trovi risposte e appuntamenti.
        </div>
      ) : (
        <>
          {active.length > 0 && (
            <section aria-label="Aperte">
              <div className={home.sectionHeader}><h2 className={home.sectionTitle}>Aperte</h2><span className={home.sectionCount}>{active.length}</span></div>
              <TicketList rows={active} />
            </section>
          )}
          {closed.length > 0 && (
            <section aria-label="Chiuse">
              <div className={home.sectionHeader}><h2 className={home.sectionTitle}>Chiuse</h2><span className={home.sectionCount}>{closed.length}</span></div>
              <TicketList rows={closed} />
            </section>
          )}
        </>
      )}
    </div>
  )
}
