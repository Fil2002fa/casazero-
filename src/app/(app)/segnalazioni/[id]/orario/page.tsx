import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireProfile } from '@/lib/auth'
import { TICKET_SELECT, ticketHeadline, type TicketRow } from '@/lib/tickets'
import { canResidentDo, nowIT, slotIsOver, visitOf } from '@/lib/ticket-visits'
import home from '../../../home.module.css'
import styles from '../../segnalazioni.module.css'
import { handlerWords } from '../../handler.server'
import { VisitCard } from '../VisitCard'
import { ChangeForm } from './ChangeForm'

export const metadata: Metadata = { title: 'Chiedi un altro orario' }

export default async function CambiaOrarioPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await requireProfile()
  const { id } = await params
  const supabase = await createClient()
  const { data, error } = await supabase.from('tickets').select(TICKET_SELECT).eq('id', id).maybeSingle()
  if (error && error.code !== '22P02') {
    console.error('[segnalazioni] lettura per cambio orario fallita', { id, error })
    throw new Error('Non è stato possibile caricare la visita. Riprova.')
  }
  if (!data) notFound()
  const t = data as TicketRow
  const now = nowIT()
  const visit = visitOf(t, now)
  // Situazione cambiata nel frattempo: la pagina della segnalazione dice com'è adesso.
  if (t.status !== 'in_lavorazione' || !canResidentDo('orario_alternativo', visit, t.visit_access, slotIsOver(t, now))) redirect(`/segnalazioni/${t.id}`)
  const fixed = visit === 'confermata'
  const { inline, comes } = await handlerWords(supabase, profile.builder_id, t.handler)

  return (
    <div className={`${home.home} pb-safe`}>
      <Link href={`/segnalazioni/${t.id}`} className={styles.back}><ChevronLeft size={17} aria-hidden="true" /> {ticketHeadline(t)}</Link>
      <h1 className={home.pageTitle}>{fixed ? 'Chiedi un altro orario' : 'Proponi un orario'}</h1>
      <div className={styles.columns}>
        {fixed && <div className={styles.sideTop}><VisitCard ticket={t} now={now} comes={comes} kept /></div>}
        <div className={styles.main}>
          <ChangeForm id={t.id} seen={t.visit_state ?? ''} today={now.slice(0, 10)} who={inline}
            current={fixed ? { data: t.appointment_date ?? '', dalle: t.appointment_time ?? '', alle: t.appointment_end ?? '' } : null} />
        </div>
      </div>
    </div>
  )
}
