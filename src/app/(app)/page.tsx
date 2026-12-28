import Link from 'next/link'
import Image from 'next/image'
import { ArrowRight, BookOpen, CalendarDays, ChevronRight, CircleCheck, FileText, FolderOpen, MapPin, MessageSquareText, Plus, Wrench, type LucideIcon } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireProfile, getUser } from '@/lib/auth'
import type { ObligationType } from '@/types/database'
import { formatDateIT } from '@/lib/formatDate'
import { formatUnitLabel } from '@/lib/formatUnitLabel'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { buildGreeting } from '@/lib/greeting'
import { isDueThisWeek, summarizeHome, upcomingItems } from '@/lib/home-summary'
import { getActiveMembership } from '@/lib/resident-unit'
import { loadResidenceDocumentRows } from '@/lib/document-rows.server'
import { displayDate, groupHomeDocuments, homeDocumentTitle } from '@/lib/home-documents'
import { usablePhotoUrl } from '@/lib/home-card'
import { TICKET_SELECT, awaitsConfirmation, isOpenTicket, residentLines, residentTurn, ticketHeadline, todayRows, type TicketRow } from '@/lib/tickets'
import { dateLongIT, dayLongIT, nowIT } from '@/lib/ticket-visits'
import styles from './home-page.module.css'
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

type Task = { key: string; href: string; icon: LucideIcon; title: string; detail: string; action: string; tone?: 'ask' | 'late' }

function TaskRow({ t }: { t: Task }) {
  const Icon = t.icon
  return (
    <div className={`${styles.task} ${t.tone === 'late' ? styles.taskLate : ''}`}>
      <span className={styles.taskIcon} aria-hidden="true"><Icon size={22} strokeWidth={1.8} /></span>
      <div className={styles.taskText}>
        <strong>{t.title}</strong>
        <span className={`${styles.clamp} ${t.tone === 'late' ? styles.late : ''}`}>{t.detail}</span>
      </div>
      <Link href={t.href} className={`${styles.button} ${t.tone === 'ask' ? styles.primary : ''}`} aria-label={`${t.action}: ${t.title}`}>{t.action}</Link>
    </div>
  )
}

function CardHead({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children?: React.ReactNode }) {
  return <div className={styles.cardHead}><h2><Icon size={23} strokeWidth={1.8} aria-hidden="true" />{title}</h2>{children}</div>
}

const More = ({ href, label, what }: { href: string; label: string; what: string }) => (
  <Link href={href} className={styles.more} aria-label={`${label}: ${what}`}>{label}<ArrowRight size={18} aria-hidden="true" /></Link>
)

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
    // Voci del piano (oggi e linea delle manutenzioni): si scarta in SQL solo ciò che non può mai esserlo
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
  // La linea delle manutenzioni: cinque voci datate, le scadute per prime. Mai un consiglio (upcomingItems li esclude).
  const upcoming = upcomingItems(items, today, null, 5)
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
  // L'anno si scrive solo quando non è quello in corso.
  const dayOf = (iso: string | null) => dateLongIT(iso).replace(` ${now.slice(0, 4)}`, '')

  // Prima quello che si chiede, poi la manutenzione, poi le visite già fissate.
  const fromTickets = openTickets.flatMap(t => todayRows(t, now).map((r, i): Task & { kind: 'ask' | 'visit' } => ({
    key: `${t.id}-${i}`, href: `/segnalazioni/${t.id}`, kind: r.kind, icon: r.kind === 'ask' ? MessageSquareText : CalendarDays,
    title: r.title, detail: r.detail, action: r.action, tone: r.kind === 'ask' ? 'ask' : undefined,
  })))
  const tasks: Task[] = [
    ...fromTickets.filter(r => r.kind === 'ask'),
    ...(top ? [{
      key: top.item.id, href: `/manutenzioni/${top.item.id}`, icon: Wrench, title: top.item.maintenance_templates?.title ?? 'Manutenzione', action: 'Dettagli',
      detail: `${top.overdue ? 'Manutenzione scaduta il' : 'Manutenzione da fare entro il'} ${dayOf(top.item.next_due_date)}`, tone: top.overdue ? 'late' as const : undefined,
    }] : []),
    ...fromTickets.filter(r => r.kind === 'visit'),
  ]
  const recentDocs = groupHomeDocuments(docsResult.docs).slice(0, 2)
  const works = ((fascicolo.data ?? []) as unknown as { id: string; completed_at: string; maintenance_items: unknown }[]).map(c => ({
    id: c.id, date: c.completed_at,
    title: normalizeEmbed<{ title: string }>(normalizeEmbed<{ maintenance_templates: unknown }>(c.maintenance_items)?.maintenance_templates)?.title ?? 'Intervento',
  }))

  const residenceName = unit?.residences?.name ?? 'La tua residenza'
  const photoUrl      = usablePhotoUrl(unit?.residences?.photo_url)
  const address       = unit?.residences?.address?.trim() || null
  const greeting      = buildGreeting(profile.full_name, user?.email, new Date())
  const quiet         = tasks.length === 0
  const place         = [address, unit ? formatUnitLabel(unit.label) : null].filter(Boolean).join(' · ')
  const todayLabel    = dayLongIT(now)

  return (
    <div className={`${styles.page} pb-safe`}>
      <header className={styles.head}>
        <h1>{greeting.name ? `${greeting.word}, ${greeting.name}` : greeting.word}</h1>
        <p className={styles.date}><CalendarDays size={19} strokeWidth={1.8} aria-hidden="true" />{todayLabel.charAt(0).toUpperCase() + todayLabel.slice(1)} {now.slice(0, 4)}</p>
      </header>

      <div className={`${styles.card} ${styles.hero}`}>
        <section className={styles.today} aria-label="La tua casa, oggi">
          <h2>La tua casa, oggi</h2>
          {tasks.slice(0, 4).map(t => <TaskRow key={t.key} t={t} />)}
          {tasks.length > 4 && <More href="/segnalazioni" label="Vedi anche le altre" what="segnalazioni" />}
          {quiet && (
            <div className={styles.task}>
              <span className={styles.taskIcon} aria-hidden="true"><CircleCheck size={22} strokeWidth={1.8} /></span>
              <div className={styles.taskText}>
                <strong>Niente da fare oggi</strong>
                <span>
                  {planError ? 'Il piano di manutenzione non si carica in questo momento.'
                    : awaitingDelivery ? 'Il piano di manutenzione parte dalla consegna della casa.'
                    : next?.item.next_due_date ? `Prossima manutenzione: ${next.item.maintenance_templates?.title ?? 'Manutenzione'}, ${dateLongIT(next.item.next_due_date)}.`
                    : 'Non ci sono manutenzioni in programma.'}
                </span>
              </div>
            </div>
          )}
        </section>
        {/* Senza foto restano nome e indirizzo su fondo chiaro: nessun disegno, nessun segnaposto. */}
        <section className={`${styles.house} ${photoUrl ? styles.withPhoto : ''}`} aria-label="La tua casa">
          {photoUrl && <Image src={photoUrl} alt={`Foto di ${residenceName}`} fill sizes="(min-width: 1024px) 45vw, 100vw" priority className="object-cover" />}
          <div className={styles.houseText}>
            <strong>{residenceName}</strong>
            {place ? <span><MapPin size={17} strokeWidth={1.8} aria-hidden="true" />{place}</span> : !unit && <span>Nessuna unità associata</span>}
          </div>
        </section>
      </div>

      <section className={`${styles.card} ${styles.pad}`} aria-label="Manutenzioni">
        <CardHead title="Manutenzioni" icon={Wrench}><More href="/manutenzioni" label="Vedi tutte" what="Manutenzioni" /></CardHead>
        {upcoming.length > 0 ? (
          <ol className={styles.timeline}>
            {upcoming.map(({ item: i, state }) => (
              <li key={i.id}>
                <Link href={`/manutenzioni/${i.id}`} className={`${styles.point} ${state === 'scaduta' ? styles.pointLate : ''}`}>
                  <strong>{state === 'scaduta' ? `Scaduta il ${dayOf(i.next_due_date)}` : i.next_due_date ? dateLongIT(i.next_due_date) : 'Data da definire'}</strong>
                  <span className={styles.clamp}>{i.maintenance_templates?.title ?? 'Manutenzione'}</span>
                </Link>
              </li>
            ))}
          </ol>
        ) : <p className={styles.none}>{planError ? 'Il piano non si carica in questo momento.' : 'Niente in programma.'}</p>}
      </section>

      <div className={styles.duo}>
        <section className={`${styles.card} ${styles.pad}`} aria-label="Documenti">
          <CardHead title="Documenti" icon={FolderOpen}><More href="/documenti" label="Vedi tutti" what="Documenti" /></CardHead>
          {recentDocs.length > 0 ? recentDocs.map(({ key, latest: d }) => (
            <Link key={key} href={`/documenti?apri=${encodeURIComponent(d.id)}`} className={styles.row}>
              <FileText size={19} strokeWidth={1.8} aria-hidden="true" />
              <span className={styles.rowText}><span title={d.file_name}>{homeDocumentTitle(d)}</span><small>{formatDateIT(displayDate(d))}</small></span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          )) : <p className={styles.none}>{docsResult.error ? 'Non si caricano in questo momento.' : 'Compariranno qui appena caricati.'}</p>}
        </section>

        <section className={`${styles.card} ${styles.pad}`} aria-label="Fascicolo">
          <CardHead title="Fascicolo dei lavori" icon={BookOpen}>{works.length > 0 && <More href="/fascicolo" label="Vedi tutto" what="Fascicolo" />}</CardHead>
          {works.length > 0 ? works.map(w => (
            <Link key={w.id} href="/fascicolo" className={styles.row}>
              <span className={styles.rowText}><span>{w.title}</span><small>{formatDateIT(w.date.slice(0, 10))}</small></span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          )) : (
            <p className={styles.none}>
              {fascicolo.error ? 'Non si carica in questo momento.' : <><strong>Nessun lavoro registrato</strong>Qui trovi le manutenzioni che segni come fatte e le ricevute che alleghi.</>}
            </p>
          )}
        </section>
      </div>

      <section className={`${styles.card} ${styles.pad}`} aria-label="Segnalazioni">
        <CardHead title="Segnalazioni" icon={MessageSquareText}>
          <Link href="/segnalazioni/nuova" className={`${styles.button} ${styles.primary}`}><Plus size={18} aria-hidden="true" />Segnala un problema</Link>
        </CardHead>
        {openTickets.length > 0 ? openTickets.slice(0, 3).map(t => (
          <Link key={t.id} href={`/segnalazioni/${t.id}`} className={styles.row}>
            <span className={styles.rowText}><span>{ticketHeadline(t)}</span><small>{residentLines(t, now).main ?? residentLines(t, now).ask}</small></span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        )) : <p className={styles.none}>{ticketsResult.error ? 'Non si caricano in questo momento.' : 'Nessuna segnalazione aperta. Se qualcosa non va, scrivilo e allega una foto.'}</p>}
        <More href="/segnalazioni" label="Tutte le segnalazioni" what="aperte e chiuse" />
      </section>
    </div>
  )
}
