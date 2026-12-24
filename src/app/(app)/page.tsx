import Link from 'next/link'
import Image from 'next/image'
import { ArrowRight, BookOpen, House, MessageSquareWarning, Search, Building2, CalendarClock, ChevronRight, FileText, Mail, Phone, Home as HomeIcon, Check } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireProfile, getUser } from '@/lib/auth'
import type { ObligationType } from '@/types/database'
import { formatDateIT } from '@/lib/formatDate'
import type { ListState } from '@/lib/maintenance-list'
import { formatUnitLabel } from '@/lib/formatUnitLabel'
import { pluralize } from '@/lib/pluralize'
import { HomeRiepilogo } from './HomeRiepilogo'
import { buildGreeting } from '@/lib/greeting'
import { summarizeHome, upcomingItems } from '@/lib/home-summary'
import { getActiveMembership } from '@/lib/resident-unit'
import { loadResidenceDocumentRows } from '@/lib/document-rows.server'
import { groupHomeDocuments, homeDocumentTitle, displayDate } from '@/lib/home-documents'
import { SISTEMA_LABELS } from '@/lib/document-classification'
import { deliveryChip, fileTypeLabel, residenceInitials, usablePhotoUrl } from '@/lib/home-card'
import { TICKET_SELECT, awaitsConfirmation, isOpenTicket, nextStep, ticketTitle, type TicketRow } from '@/lib/tickets'
import styles from './home.module.css'
import {
  isCountable, isAwaitingDelivery, resolveCompletionMode, formatRelativeDue, todayISO,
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

const CHIP_BY_STATE: Record<ListState, string> = {
  scaduta: styles.chipOverdue,
  in_corso: styles.chipSoon,
  entro_30: styles.chipSoon,
  piu_avanti: styles.chipNeutral,
  in_attesa_consegna: styles.chipNeutral,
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
  const { data: rawUrgent } = unit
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
    : { data: [] }

  const summary = summarizeHome(((rawUrgent ?? []) as unknown as ItemRow[]).filter(i => i.unit_id !== null), today)
  const upcoming = upcomingItems((rawUrgent ?? []) as unknown as ItemRow[], today, summary.top?.item.id ?? null)

  // Voci il cui piano non è partito: la data di consegna non è registrata.
  // Si leggono dalla STESSA lista dei candidati urgenti (nessuna query in più:
  // quella select non filtra per data) e servono solo a decidere se, in assenza
  // di una prossima scadenza, il motivo è "non c'è ancora niente in programma"
  // oppure "il piano non è partito". Sono due messaggi diversi.
  // Stessa espressione di prima, solo nominata: HomeRiepilogo la riceve e la
  // home la usa per non ripetere il messaggio di attesa consegna.
  const riepilogoAwaiting =
    ((rawUrgent ?? []) as unknown as ItemRow[]).some(i => isAwaitingDelivery(i) && resolveCompletionMode(i) === 'residente') &&
    !((rawUrgent ?? []) as unknown as ItemRow[]).some(i => isCountable(i) && resolveCompletionMode(i) === 'residente' && i.next_due_date !== null)

  // Quattro letture indipendenti, in parallelo.
  // Documenti della casa: stesso loader di /documenti, client di sessione (RLS:
  // documenti della mia unità e della residenza). I più recenti per caricamento.
  // Contatto del costruttore: client di sessione, la RLS "builders: members can read
  // own" lascia al residente solo il proprio (verificato con simulazione RLS).
  // L'amministratore non è leggibile dal residente con le policy attuali: non c'è.
  // Teaser fascicolo. Perimetro IDENTICO a /fascicolo tab "Tutti" per un client
  // (unità + parti condominiali): residence_id = mia residenza AND (unit_id = mia
  // unità OR unit_id IS NULL). Vincolo di allineamento: se cambia il filtro qui va
  // cambiato anche in src/app/(app)/fascicolo/page.tsx (query completions). Solo
  // lettura via createClient (RLS), mai service client.
  const [docsResult, { data: builder }, fascicolo, ticketsResult] = await Promise.all([
    unit
      ? loadResidenceDocumentRows(supabase, unit.residence_id)
      : Promise.resolve({ docs: [], units: [], error: null }),
    profile.builder_id
      ? supabase.from('builders').select('name, contact_email, contact_phone').eq('id', profile.builder_id).maybeSingle()
      : Promise.resolve({ data: null }),
    unit
      ? supabase
          .from('completions')
          .select('completed_at', { count: 'exact' })
          .eq('residence_id', unit.residence_id)
          .or(`unit_id.eq.${unit.id},unit_id.is.null`)
          .order('completed_at', { ascending: false })
          .limit(1)
      : Promise.resolve({ count: 0, data: [] }),
    supabase.from('tickets').select(TICKET_SELECT).in('status', ['nuova', 'in_lavorazione', 'risolta']).is('confirmed_at', null).order('updated_at', { ascending: false }).limit(20),
  ])
  // Se questa lettura fallisce la Home resta intera: mancano solo le segnalazioni.
  if (ticketsResult.error) console.error('[home] lettura segnalazioni fallita', { profileId: profile.id, error: ticketsResult.error })
  const openTickets = ((ticketsResult.data ?? []) as TicketRow[])
    .filter(t => isOpenTicket(t.status) || awaitsConfirmation(t))
    .sort((a, b) => Number(awaitsConfirmation(b)) - Number(awaitsConfirmation(a)))
  const docGroups = groupHomeDocuments(docsResult.docs)
  const recentDocs = docGroups.slice(0, 3)
  const fascicoloCount = fascicolo.count ?? 0
  const lastCompletedAt: string | null = fascicolo.data?.[0]?.completed_at ?? null
  const lastCompletedLabel = lastCompletedAt
    ? new Date(lastCompletedAt).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
    : null

  const residenceName = unit?.residences?.name ?? 'La tua residenza'
  const photoUrl      = usablePhotoUrl(unit?.residences?.photo_url)
  const address       = unit?.residences?.address?.trim() || null
  const greeting      = buildGreeting(profile.full_name, user?.email, new Date())
  const delivery      = deliveryChip(unit?.delivery_date, today)

  return (
    <div className={`${styles.home} pb-safe`}>
      <div>
        <div className={styles.eyebrow}>La tua casa</div>
        <h1 className={styles.pageTitle}>
          {greeting.name ? `${greeting.word}, ${greeting.name}` : greeting.word}
          <span>.</span>
        </h1>
        <p className={styles.lead}>Cosa c&apos;è da fare, i documenti della casa e chi contattare. Tutto in un posto.</p>
      </div>

      {/* Card residenza: non cliccabile. Foto se valida, altrimenti iniziali. */}
      <section className={styles.resCard} aria-label="La tua residenza">
        {photoUrl ? (
          <div className="relative h-[138px] bg-background">
            {/* Elemento LCP della home: next/image + priority. sizes: colonna max-w-lg
                (32rem) meno 20px di padding per lato = 472px; sotto, 100vw - 40px. */}
            <Image
              src={photoUrl}
              alt={residenceName}
              fill
              sizes="(min-width: 560px) 472px, calc(100vw - 2.5rem)"
              priority
              className="object-cover"
            />
          </div>
        ) : (
          <div className={styles.resVisual} aria-hidden="true">
            <span className={styles.resInitials}>{residenceInitials(residenceName)}</span>
            <HomeIcon className={styles.resIco} size={54} strokeWidth={1.4} />
          </div>
        )}
        <div className={styles.resBody}>
          <h2 className={styles.resName}>{residenceName}</h2>
          <div className={styles.resAddr}>{address ?? 'Indirizzo non indicato'}</div>
          <div className={styles.pillRow}>
            {unit
              ? <span className={`${styles.chip} ${styles.chipNeutral}`}>{formatUnitLabel(unit.label)}</span>
              : <span className={`${styles.chip} ${styles.chipNeutral}`}>Nessuna unità associata</span>}
            {unit && (
              <span className={`${styles.chip} ${delivery.tone === 'done' ? styles.chipDone : styles.chipSoon}`}>
                {delivery.tone === 'done' && <Check size={12} aria-hidden="true" />}
                {delivery.text}
              </span>
            )}
          </div>
        </div>
      </section>

      <HomeRiepilogo
        awaitingDelivery={riepilogoAwaiting}
        overdue={summary.overdue}
        soon={summary.soon}
        top={summary.top && {
          overdue: summary.top.overdue,
          item: {
            id: summary.top.item.id,
            title: summary.top.item.maintenance_templates?.title ?? 'Manutenzione',
            dueISO: summary.top.item.next_due_date,
          },
        }}
        today={today}
      />

      {/* Azioni: le due cose che si fanno quando serve qualcosa */}
      <nav className={styles.actions} aria-label="Cosa vuoi fare">
        <Link href="/segnalazioni/nuova" className={styles.action}><MessageSquareWarning size={20} strokeWidth={1.7} aria-hidden="true" />Segnala un problema</Link>
        <Link href="/cerca" className={styles.action}><Search size={20} strokeWidth={1.7} aria-hidden="true" />Cerca nella tua casa</Link>
      </nav>

      {openTickets.length > 0 && (
        <section aria-label="Le tue segnalazioni">
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Le tue segnalazioni</h2>
            <span className={styles.sectionCount}>{openTickets.length} {openTickets.length === 1 ? 'aperta' : 'aperte'}</span>
          </div>
          <div className={styles.listCard}>
            {openTickets.slice(0, 3).map(t => {
              const step = nextStep(t)
              return (
                <Link key={t.id} href={`/segnalazioni/${t.id}`} className={styles.listRow}>
                  <div className={styles.lrBody}>
                    <div className={styles.lrTitle}>{ticketTitle(t)}</div>
                    <div className={styles.lrSub}>
                      {awaitsConfirmation(t) ? 'È tutto a posto? Serve la tua conferma' : step ? `${step.text}, ${formatDateIT(step.date)}` : t.status === 'nuova' ? 'In attesa di risposta' : 'Presa in carico'}
                    </div>
                  </div>
                  <ChevronRight size={16} className={styles.arrow} aria-hidden="true" />
                </Link>
              )
            })}
            <div className={styles.listFoot}><Link href="/segnalazioni" className={styles.ghostLink}>Tutte le segnalazioni <ArrowRight size={15} aria-hidden="true" /></Link></div>
          </div>
        </section>
      )}

      {/* In arrivo: prossime 3 voci dopo quella in evidenza nella card verde */}
      <section aria-label="In arrivo">
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>In arrivo</h2>
          {upcoming.length > 0 && <span className={styles.sectionCount}>{pluralize(upcoming.length, 'voce', 'voci')}</span>}
        </div>
        {upcoming.length === 0 ? (
          <div className={styles.empty}>
            <strong>Niente in arrivo</strong>
            Non ci sono altre manutenzioni in programma.
          </div>
        ) : (
          <div className={styles.listCard}>
            {upcoming.map(({ item: i, state, label }) => (
              <Link key={i.id} href={`/manutenzioni/${i.id}`} className={styles.listRow}>
                <div className={styles.symbol} aria-hidden="true"><CalendarClock size={19} /></div>
                <div className={styles.lrBody}>
                  <div className={styles.lrTitle}>{i.maintenance_templates?.title ?? 'Manutenzione'}</div>
                  <div className={styles.lrSub}>
                    {i.next_due_date === null
                      ? 'Da definire'
                      : state === 'scaduta' ? `Scaduta il ${formatDateIT(i.next_due_date)}` : formatRelativeDue(i.next_due_date, today)}
                    {i.maintenance_templates?.scope === 'condominium' && ' · Parti comuni'}
                  </div>
                </div>
                <div className={styles.lrEnd}>
                  <span className={`${styles.chip} ${CHIP_BY_STATE[state]}`}>{label}</span>
                </div>
              </Link>
            ))}
            <div className={styles.listFoot}>
              <Link href="/manutenzioni" className={styles.ghostLink}>Apri il piano di manutenzione <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
          </div>
        )}
      </section>

      {/* Documenti della casa */}
      <section aria-label="Documenti della casa">
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Documenti della casa</h2>
          {docGroups.length > 0 && <span className={styles.sectionCount}>{pluralize(docGroups.length, 'documento', 'documenti')}</span>}
        </div>
        {docsResult.error ? (
          <div className={styles.empty}>
            <strong>Documenti non disponibili</strong>
            Non è stato possibile caricarli. Riprova tra poco.
          </div>
        ) : recentDocs.length === 0 ? (
          <div className={styles.empty}>
            <strong>Nessun documento</strong>
            I documenti della tua casa compariranno qui appena caricati.
          </div>
        ) : (
          <div className={styles.listCard}>
            {recentDocs.map(({ key, latest: d, extra }) => (
              <Link key={key} href="/documenti" className={styles.listRow}>
                <div className={`${styles.symbol} ${styles.docIco}`} aria-hidden="true"><FileText size={19} /></div>
                <div className={styles.lrBody}>
                  <div className={`${styles.lrTitle} ${styles.lrClamp}`} title={d.file_name}>{homeDocumentTitle(d)}</div>
                  <div className={styles.lrSub}>
                    {[d.sistema ? SISTEMA_LABELS[d.sistema] : null, formatDateIT(displayDate(d)), extra > 0 ? `+${pluralize(extra, 'versione', 'versioni')}` : null].filter(Boolean).join(' · ')}
                  </div>
                </div>
                {fileTypeLabel(d.file_name) && (
                  <div className={styles.lrEnd}><span className={styles.docType}>{fileTypeLabel(d.file_name)}</span></div>
                )}
              </Link>
            ))}
            <div className={styles.listFoot}>
              <Link href="/documenti" className={styles.ghostLink}>Apri l&apos;archivio documenti <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
          </div>
        )}
      </section>

      {/* Contatti utili */}
      <section aria-label="Contatti utili">
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Contatti utili</h2>
        </div>
        {builder ? (
          <div className={styles.contactCard}>
            <div className={styles.symbol} aria-hidden="true"><Building2 size={19} /></div>
            <div className={styles.ccBody}>
              <div className={styles.ccRole}>Costruttore</div>
              <div className={styles.ccName}>{builder.name}</div>
              {!builder.contact_email && !builder.contact_phone && <div className={styles.ccNote}>Contatti non indicati</div>}
            </div>
            <div className={styles.ccActions}>
              {builder.contact_phone && (
                <a href={`tel:${builder.contact_phone.replace(/[^\d+]/g, '')}`} className={styles.iconBtn} aria-label={`Chiama ${builder.name}`}><Phone size={16} aria-hidden="true" /></a>
              )}
              {builder.contact_email && (
                <a href={`mailto:${builder.contact_email}`} className={styles.iconBtn} aria-label={`Scrivi a ${builder.name}`}><Mail size={16} aria-hidden="true" /></a>
              )}
            </div>
          </div>
        ) : (
          <div className={styles.empty}>
            <strong>Contatti non disponibili</strong>
            I riferimenti del costruttore non sono ancora indicati.
          </div>
        )}
      </section>

      {/* Scheda della casa, impianto per impianto */}
      <div className={styles.listCard} style={{ marginTop: 25 }}>
        <Link href="/casa" className={styles.listRow} style={{ borderBottom: 0 }}>
          <div className={styles.symbol} aria-hidden="true"><House size={19} /></div>
          <div className={styles.lrBody}>
            <div className={styles.lrTitle}>La mia casa</div>
            <div className={styles.lrSub}>Impianti, chi li ha fatti, manuali e garanzie</div>
          </div>
          <ChevronRight size={16} className={styles.arrow} aria-hidden="true" />
        </Link>
      </div>

      {/* Teaser fascicolo — intero blocco cliccabile, nessun interattivo annidato */}
      <div className={styles.listCard} style={{ marginTop: 10 }}>
        <Link href="/fascicolo" className={styles.listRow} style={{ borderBottom: 0 }}>
          <div className={styles.symbol} aria-hidden="true"><BookOpen size={19} /></div>
          <div className={styles.lrBody}>
            <div className={styles.lrTitle}>Fascicolo</div>
            <div className={styles.lrSub}>
              {fascicoloCount > 0
                ? `${pluralize(fascicoloCount, 'intervento registrato', 'interventi registrati')} · ultimo ${lastCompletedLabel}`
                : 'Ancora nessun intervento registrato'}
            </div>
          </div>
          <ChevronRight size={16} className={styles.arrow} aria-hidden="true" />
        </Link>
      </div>
    </div>
  )
}
