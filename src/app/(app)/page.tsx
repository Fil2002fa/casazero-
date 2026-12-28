import Link from 'next/link'
import Image from 'next/image'
import { ChevronRight } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireProfile, getUser } from '@/lib/auth'
import type { ObligationType } from '@/types/database'
import { formatDateIT } from '@/lib/formatDate'
import { formatUnitLabel } from '@/lib/formatUnitLabel'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { buildGreeting } from '@/lib/greeting'
import { countLater, isDueThisWeek, summarizeHome, upcomingItems } from '@/lib/home-summary'
import { getActiveMembership } from '@/lib/resident-unit'
import { loadResidenceDocumentRows } from '@/lib/document-rows.server'
import { groupHomeDocuments, homeDocumentTitle } from '@/lib/home-documents'
import { residenceInitials, usablePhotoUrl } from '@/lib/home-card'
import { TICKET_SELECT, awaitsConfirmation, isOpenTicket, residentLines, residentTurn, showsToday, ticketHeadline, type TicketRow } from '@/lib/tickets'
import { nowIT } from '@/lib/ticket-visits'
import styles from './home.module.css'
import {
  isCountable, isAwaitingDelivery, resolveCompletionMode, todayISO,
  LIVE_STATUS_FIELDS, LIVE_STATUS_TEMPLATE_FIELDS, type LiveStatusItem,
} from '@/lib/maintenance-status'

// Card urgenti: campi live (helper) + display. Estende LiveStatusItem così lo
// stato mostrato deriva da next_due_date, mai dal campo status salvato.
type ItemRow = LiveStatusItem & {
  id: string
  unit_id: string | null
  obligation_type: ObligationType | null
  frequency_months: number | null
  maintenance_templates:
    | (NonNullable<LiveStatusItem['maintenance_templates']> & {
        title: string
        category: string
        scope: string
        obligation_type: ObligationType | null
        frequency_months: number | null
      })
    | null
}

/** Un titolo, due righe e la strada per vedere tutto. Sul telefono restano titolo e strada. */
function Shelf({ href, title, sub, empty, children }: { href: string; title: string; sub: string; empty: string; children: React.ReactNode[] }) {
  return (
    <section className={styles.shelf} aria-label={title}>
      <Link href={href} className={styles.shelfHead}>
        <span className={styles.shelfText}>
          <span className={styles.shelfTitle}>{title}</span>
          <span className={styles.shelfSub}>{sub}</span>
        </span>
        <span className={styles.shelfAll}>Vedi tutto</span>
        <ChevronRight size={18} className={styles.shelfGo} aria-hidden="true" />
      </Link>
      <div className={styles.shelfRows}>{children.length > 0 ? children : <p className={styles.shelfEmpty}>{empty}</p>}</div>
    </section>
  )
}

export default async function HomePage() {
  const profile = await requireProfile()
  const user = await getUser()
  const supabase = await createClient()

  const today = todayISO()

  const { data: membership } = await getActiveMembership(profile.id)
  const unit = membership?.units as unknown as {
    id: string; label: string; delivery_date: string | null; residence_id: string
    residences: { name: string; photo_url: string | null; address: string | null } | null
  } | null

  // Perimetro esplicito (mia unità + parti comuni), oltre alla RLS.
    // Voci del piano (card verde e In arrivo): si scarta in SQL solo ciò che non può mai esserlo
    // (completata, esclusa dal piano) e si deriva lo stato in JS con
    // isOverdueLive/isInCorso. Filtrare su status IN ('scaduta','in_corso')
    // qui darebbe un conteggio stale: quel campo lo avanza solo il cron.
  const { data: rawUrgent, error: planError } = unit
    ? await supabase
      .from('maintenance_items')
      .select(`
        id, unit_id, ${LIVE_STATUS_FIELDS}, obligation_type, frequency_months,
        maintenance_templates!inner(${LIVE_STATUS_TEMPLATE_FIELDS}, title, category, scope, obligation_type, frequency_months)
      `)
      .eq('residence_id', unit.residence_id)
      .or(`unit_id.eq.${unit.id},unit_id.is.null`)
      .neq('status', 'completata')
      .eq('activation_status', 'inclusa')
      .order('next_due_date', { ascending: true, nullsFirst: false })
    : { data: [], error: null }

  // Solo le voci dell'appartamento: conteggi, riga di oggi ed elenco dallo stesso array.
  const items = ((rawUrgent ?? []) as unknown as ItemRow[]).filter(i => i.unit_id !== null)
  const summary = summarizeHome(items, today)
  const top = summary.top && isDueThisWeek(summary.top, today) ? summary.top : null
  const later = countLater(items, today)
  const upcoming = upcomingItems(items, today, top?.item.id ?? null, 2)
  const next = upcomingItems(items, today, null, 1)[0] ?? null

  // Piano non partito: la data di consegna non è registrata.
  const awaitingDelivery =
    items.some(i => isAwaitingDelivery(i) && resolveCompletionMode(i) === 'residente') &&
    !items.some(i => isCountable(i) && resolveCompletionMode(i) === 'residente' && i.next_due_date !== null)

  // Tre letture indipendenti, in parallelo.
  // Documenti della casa: stesso loader di /documenti, client di sessione (RLS:
  // documenti della mia unità e della residenza). I più recenti per caricamento.
  // Fascicolo. Perimetro IDENTICO a /fascicolo tab "Tutti" per un client
  // (unità + parti condominiali): residence_id = mia residenza AND (unit_id = mia
  // unità OR unit_id IS NULL). Vincolo di allineamento: se cambia il filtro qui va
  // cambiato anche in src/app/(app)/fascicolo/page.tsx (query completions). Solo
  // lettura via createClient (RLS), mai service client.
  const [docsResult, fascicolo, ticketsResult] = await Promise.all([
    unit
      ? loadResidenceDocumentRows(supabase, unit.residence_id)
      : Promise.resolve({ docs: [], units: [], error: null }),
    unit
      ? supabase
          .from('completions')
          .select('id, completed_at, maintenance_items(maintenance_templates(title))', { count: 'exact' })
          .eq('residence_id', unit.residence_id)
          .or(`unit_id.eq.${unit.id},unit_id.is.null`)
          .order('completed_at', { ascending: false })
          .limit(2)
      : Promise.resolve({ count: 0, data: [], error: null }),
    supabase.from('tickets').select(TICKET_SELECT).in('status', ['nuova', 'in_lavorazione', 'risolta']).is('confirmed_at', null).order('updated_at', { ascending: false }).limit(20),
  ])
  // Se una di queste letture fallisce la Home resta intera: manca solo quel pezzo.
  if (ticketsResult.error) console.error('[home] lettura segnalazioni fallita', { profileId: profile.id, error: ticketsResult.error })
  if (fascicolo.error) console.error('[home] lettura fascicolo fallita', { profileId: profile.id, error: fascicolo.error })
  if (planError) console.error('[home] lettura piano fallita', { profileId: profile.id, error: planError })

  const now = nowIT()
  const openTickets = ((ticketsResult.data ?? []) as TicketRow[])
    .filter(t => isOpenTicket(t.status) || awaitsConfirmation(t))
    .sort((a, b) => Number(residentTurn(b, now)) - Number(residentTurn(a, now)))
  // Una segnalazione sta in un posto solo: in "oggi" se c'è una visita o tocca al residente, altrimenti sotto.
  const todayTickets = openTickets.filter(t => showsToday(t, now))
  const otherTickets = openTickets.filter(t => !showsToday(t, now))
  const recentDocs = groupHomeDocuments(docsResult.docs).slice(0, 2)
  const works = ((fascicolo.data ?? []) as unknown as { id: string; completed_at: string; maintenance_items: unknown }[]).map(c => ({
    id: c.id, date: c.completed_at,
    title: normalizeEmbed<{ title: string }>(normalizeEmbed<{ maintenance_templates: unknown }>(c.maintenance_items)?.maintenance_templates)?.title ?? 'Intervento',
  }))

  const residenceName = unit?.residences?.name ?? 'La tua residenza'
  const photoUrl      = usablePhotoUrl(unit?.residences?.photo_url)
  const address       = unit?.residences?.address?.trim() || null
  const greeting      = buildGreeting(profile.full_name, user?.email, new Date())
  const quiet         = !top && todayTickets.length === 0

  return (
    <div className={`${styles.home} pb-safe`}>
      <header className={styles.hello}>
        {photoUrl ? (
          <div className={styles.helloPhoto}>
            {/* Elemento LCP della home: next/image + priority. */}
            <Image src={photoUrl} alt={residenceName} fill sizes="(min-width: 1024px) 190px, 92px" priority className="object-cover" />
          </div>
        ) : <div className={`${styles.helloPhoto} ${styles.helloInitials}`} aria-hidden="true">{residenceInitials(residenceName)}</div>}
        <div className={styles.helloText}>
          <h1 className={styles.helloTitle}>{greeting.name ? `${greeting.word}, ${greeting.name}` : greeting.word}</h1>
          <p>{residenceName}{unit ? `, ${formatUnitLabel(unit.label)}` : ''}</p>
          {address && <p className={styles.helloAddress}>{address}</p>}
          {!unit && <p>Nessuna unità associata</p>}
        </div>
      </header>

      <section className={styles.today} aria-label="La tua casa, oggi">
        <h2>La tua casa, oggi</h2>
        {top && (
          <Link href={`/manutenzioni/${top.item.id}`} className={styles.todayRow}>
            <span className={styles.todayText}>
              <strong>{top.item.maintenance_templates?.title ?? 'Manutenzione'}</strong>
              {top.item.next_due_date && <span className={top.overdue ? styles.todayLate : undefined}>{top.overdue ? `Scaduta il ${formatDateIT(top.item.next_due_date)}` : `Entro il ${formatDateIT(top.item.next_due_date)}`}</span>}
            </span>
            <span className={styles.todayGo}>Apri</span>
          </Link>
        )}
        {todayTickets.slice(0, 3).map(t => {
          const { main, ask } = residentLines(t, now)
          return (
            <Link key={t.id} href={`/segnalazioni/${t.id}`} className={styles.todayRow}>
              <span className={styles.todayText}>
                <strong>{ticketHeadline(t)}</strong>
                {main && <span>{main}</span>}
                {ask && <span className={styles.todayAsk}>{ask}</span>}
              </span>
              <span className={styles.todayGo}>{ask ? 'Rispondi' : 'Vedi'}</span>
            </Link>
          )
        })}
        {quiet && (
          <div className={styles.todayRow}>
            <span className={styles.todayText}>
              <strong>Nessuna attività per te oggi</strong>
              <span>
                {planError ? 'Il piano di manutenzione non si carica in questo momento.'
                  : awaitingDelivery ? 'Il piano di manutenzione parte dalla consegna della casa.'
                  : next?.item.next_due_date ? `Prossima manutenzione: ${next.item.maintenance_templates?.title ?? 'Manutenzione'}, ${formatDateIT(next.item.next_due_date)}.`
                  : 'Non ci sono manutenzioni in programma.'}
              </span>
            </span>
          </div>
        )}
      </section>

      <div className={styles.shelves}>
        <Shelf href="/manutenzioni" title="Manutenzioni" sub={summary.overdue > 0 ? `${summary.overdue} da fare, ${later} in arrivo` : `${later} in arrivo`} empty="Niente in programma.">
          {upcoming.map(({ item: i, state }) => (
            <Link key={i.id} href={`/manutenzioni/${i.id}`} className={styles.shelfRow}>
              <span>{i.maintenance_templates?.title ?? 'Manutenzione'}</span>
              <span className={state === 'scaduta' ? styles.shelfLate : styles.shelfNote}>{state === 'scaduta' ? 'Scaduta' : i.next_due_date ? formatDateIT(i.next_due_date) : 'Da definire'}</span>
            </Link>
          ))}
        </Shelf>
        <Shelf href="/documenti" title="Documenti" sub="Manuali, garanzie, planimetrie" empty={docsResult.error ? 'Non si caricano in questo momento.' : 'Compariranno qui appena caricati.'}>
          {recentDocs.map(({ key, latest: d }) => (
            <Link key={key} href="/documenti" className={styles.shelfRow}>
              <span title={d.file_name}>{homeDocumentTitle(d)}</span>
              <span className={styles.shelfOpen}>Apri</span>
            </Link>
          ))}
        </Shelf>
        <Shelf href="/fascicolo" title="Fascicolo" sub={works[0] ? `Ultimo lavoro il ${formatDateIT(works[0].date.slice(0, 10))}` : 'I lavori fatti in casa'} empty={fascicolo.error ? 'Non si carica in questo momento.' : 'Ancora nessun lavoro registrato.'}>
          {works.map(w => (
            <Link key={w.id} href="/fascicolo" className={styles.shelfRow}>
              <span>{w.title}</span>
              <span className={styles.shelfNote}>{formatDateIT(w.date.slice(0, 10))}</span>
            </Link>
          ))}
        </Shelf>
      </div>

      <section className={styles.report} aria-label="Segnalazioni">
        <div className={styles.reportHead}>
          <div>
            <h2>Qualcosa non va in casa?</h2>
            <p>Scrivilo e allega una foto.</p>
          </div>
          <Link href="/segnalazioni/nuova" className={styles.reportButton}>Segnala un problema</Link>
        </div>
        {otherTickets.slice(0, 3).map(t => (
          <Link key={t.id} href={`/segnalazioni/${t.id}`} className={styles.reportRow}>
            <span>{ticketHeadline(t)}</span>
            <span className={styles.shelfNote}>{residentLines(t, now).main}</span>
          </Link>
        ))}
        <Link href="/segnalazioni" className={styles.reportAll}>Tutte le segnalazioni</Link>
      </section>
    </div>
  )
}
