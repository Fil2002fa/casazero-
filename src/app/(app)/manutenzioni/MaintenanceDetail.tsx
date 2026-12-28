import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft, FileText, ShieldCheck, Wrench, Phone, BookOpen } from 'lucide-react'
import type { ReactNode } from 'react'
import { createClient } from '@/lib/supabase/server'
import { requireProfile } from '@/lib/auth'
import { PromemoriaBadge } from '@/components/ui/Badge'
import { MAINTENANCE_STATUS_LABELS, OBLIGATION_LABELS } from '@/lib/maintenance-labels'
import { MaintenanceHeader } from './MaintenanceHeader'
import styles from './maintenance-v5.module.css'
import { CompletionAction } from './CompletionAction'
import { N3AdminActions } from '@/components/N3AdminActions'
import { AwaitingDeliveryNote } from '@/components/AwaitingDelivery'
import type { ObligationType } from '@/types/database'
import { formatRegisteredBy } from '@/lib/formatRegisteredBy'
import { formatFrequency } from '@/lib/formatFrequency'
import { pluralize } from '@/lib/pluralize'
import { isResidentGuideAvailable } from './guide-eligibility'
import { resolveMaintenanceIllustrations } from './maintenance-illustrations'
import { getResidentGuideContent } from './[id]/guida/guide-content'
import { MaintenanceIllustration } from './MaintenanceIllustration'
import {
  isOverdueLive, isAwaitingDelivery, AWAITING_DELIVERY_LABEL, resolveCompletionMode, resolveFrequencyMonths, resolveLiveStatus,
  resolveObligationType, todayISO,
  type LiveStatusItem,
} from '@/lib/maintenance-status'

function formatDate(value: string): string {
  return new Date(value.length === 10 ? `${value}T00:00:00Z` : value).toLocaleDateString('it-IT', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  })
}

function BackLink() {
  return (
    <Link href="/manutenzioni" className={styles.detailBack}>
      <ChevronLeft aria-hidden="true" className="h-4 w-4" />
      Tutte le manutenzioni
    </Link>
  )
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function InfoSection({ title, children }: { title: string; children: ReactNode }) {
  return <section><h2>{title}</h2><p>{children}</p></section>
}

/** Una voce del piano: la stessa sul telefono e accanto all'elenco, da computer. */
export async function MaintenanceDetail({ id }: { id: string }) {
  const profile = await requireProfile()
  const supabase = await createClient()

  const { data: item, error: itemError } = await supabase
    .from('maintenance_items')
    .select(`
      id, template_id, status, next_due_date, unit_id, residence_id, completion_mode, activation_status, frequency_months, obligation_type, warranty_info,
      maintenance_templates!inner(title, category, description, why_it_matters, who_does_it, what_to_keep, how_to, technical_notes, completion_mode, is_active, frequency_months, scope, obligation_type),
      suppliers(name, phone, email),
      units(label),
      residences(name)
    `)
    .eq('id', id)
    .maybeSingle()

  if (itemError) {
    console.error('[manutenzione] Errore lettura voce', { itemId: id, error: itemError })
    return (
      <div className={`${styles.listPage} ${styles.detailPage}`}>
        <MaintenanceHeader residenceName="Residenza non disponibile" unitLabel="" backToList />
        <div className={`${styles.view} ${styles.detailView}`}>
        <BackLink />
        <h1 className={styles.detailTitle}>Manutenzione</h1>
        <p role="alert" className={styles.detailNotice}>Non è stato possibile caricare la manutenzione. Riprova ricaricando la pagina.</p>
        </div>
      </div>
    )
  }
  if (!item) notFound()

  const tpl = item.maintenance_templates as unknown as {
    title: string; category: string; description: string | null
    why_it_matters: string | null; who_does_it: string | null; what_to_keep: string | null
    how_to: string[] | null; technical_notes: string | null
    completion_mode: 'residente' | 'amministratore' | 'promemoria' | null
    is_active: boolean; frequency_months: number; scope: string
  } | null

  const supplier = item.suppliers as unknown as { name: string; phone: string | null; email: string | null } | null
  const unit = item.units as unknown as { label: string } | null
  const residence = item.residences as unknown as { name: string } | null
  const liveItem = item as unknown as LiveStatusItem
  const today = todayISO()
  const mode = resolveCompletionMode(liveItem)
  const status = resolveLiveStatus(liveItem, today)
  const awaitingDelivery = isAwaitingDelivery(liveItem)
  const isCommon = item.unit_id === null
  // Stessi badge della lista (ManutenzioniList.tsx), stessi resolver voce ?? template.
  const axesItem = item as unknown as {
    obligation_type: ObligationType | null
    frequency_months: number | null
    maintenance_templates: { obligation_type: ObligationType | null; frequency_months: number | null } | null
  }
  const obligationType = resolveObligationType(axesItem)
  const frequencyMonths = resolveFrequencyMonths(axesItem)

  const formattedDue = mode !== 'promemoria' && item.next_due_date
    ? formatDate(item.next_due_date)
    : null

  // Storico completamenti per questo item
  const { data: completions, error: completionsError } = await supabase
    .from('completions')
    .select('id, completed_at, performed_by_name, notes, attachments(id, file_name)')
    .eq('item_id', id)
    .order('completed_at', { ascending: false })
    .limit(10)

  // Unità attiva del client per il form di completamento residente
  const { data: membership, error: membershipError } = await supabase
    .from('unit_members')
    .select('unit_id, units(residence_id)')
    .eq('profile_id', profile.id)
    .is('ended_at', null)
    .maybeSingle()

  if (completionsError) console.error('[manutenzione] Errore lettura storico', { itemId: id, error: completionsError })
  if (membershipError) console.error('[manutenzione] Errore lettura membership', { itemId: id, error: membershipError })

  const canCompleteResident =
    mode === 'residente' &&
    isOverdueLive(liveItem, today) &&
    profile.role === 'client' &&
    !membershipError &&
    membership?.unit_id === item.unit_id

  const membershipUnit = membership?.units as unknown as { residence_id: string } | null
  const canStartGuide = isResidentGuideAvailable({
    templateId: item.template_id,
    isClient: profile.role === 'client',
    isOwnUnit: Boolean(item.unit_id && !membershipError && membership?.unit_id === item.unit_id),
    isApartmentItem: item.unit_id !== null,
    isCommonItem: isCommon && tpl?.scope === 'condominium',
    isOwnResidence: Boolean(!membershipError && membership?.unit_id && membershipUnit?.residence_id === item.residence_id),
    completionMode: mode,
    activationStatus: item.activation_status,
    templateActive: tpl?.is_active === true,
  })

  const isAdmin = profile.role === 'admin' || profile.role === 'super_admin'
  const illustrations = canStartGuide
    ? resolveMaintenanceIllustrations(item.template_id)
    : null
  // Limita la presentazione della card ai template approvati, senza cambiare
  // i controlli di autorizzazione della guida o della registrazione.
  const guideContent = getResidentGuideContent(item.template_id)
  const showGuideCard = canStartGuide && guideContent !== null
  const isAdminMode = mode === 'amministratore'
  const registeredBy = mode === 'promemoria' ? 'Nessuna registrazione prevista.'
    : mode === 'amministratore' ? "L'amministratore di condominio."
    : mode === 'residente' ? 'Il residente associato all’unità.'
    : 'Responsabile della registrazione non indicato.'

  return (
    <div className={`${styles.listPage} ${styles.detailPage}`}>
      <MaintenanceHeader residenceName={residence?.name ?? 'La tua residenza'} unitLabel={isCommon ? 'Parti comuni' : unit?.label ?? 'Appartamento'} backToList />
      <div className={`${styles.view} ${styles.detailView}`}>
      <BackLink />
      <header className={styles.detailTop}>
        <div>
          {mode === 'promemoria' ? <PromemoriaBadge frequencyMonths={frequencyMonths} className={styles.detailReminder} />
            : <p className={`${styles.detailWhen} ${status === 'scaduta' && !awaitingDelivery ? styles.rowLate : ''}`}>
                {awaitingDelivery ? AWAITING_DELIVERY_LABEL
                  : !formattedDue ? MAINTENANCE_STATUS_LABELS[status]
                  : <>{status === 'scaduta' ? 'Scaduta il ' : status === 'in_corso' ? 'In corso, prevista il ' : 'Prossima il '}<time dateTime={item.next_due_date!}>{formattedDue}</time></>}
              </p>}
          <h1 className={styles.detailTitle}>{tpl?.title ?? 'Manutenzione'}</h1>
          <p className={styles.detailDescription}>{tpl?.description?.trim() || 'Descrizione non ancora disponibile.'}</p>
          <p className={styles.detailWho} title={`Registrazione: ${registeredBy}`}>
            {isCommon ? 'Parti comuni' : 'Il tuo appartamento'}. {mode === 'residente' ? 'Tocca a te' : mode === 'amministratore' ? 'Se ne occupa l’amministratore' : mode === 'promemoria' ? 'Solo promemoria' : registeredBy}{status === 'in_corso' && isAdminMode ? ': l’intervento è in corso' : ''}.
          </p>
        </div>
        <MaintenanceIllustration asset={illustrations?.overview} />
      </header>

      {awaitingDelivery && <AwaitingDeliveryNote shell="app" />}
      {membershipError && profile.role === 'client' && mode === 'residente' && !isCommon && (
        <p role="alert" className={styles.detailNotice}>Non è stato possibile verificare la tua associazione all’unità. La registrazione non è disponibile: riprova ricaricando la pagina.</p>
      )}
      {canCompleteResident && !isCommon && (
        <CompletionAction itemId={item.id} unitId={item.unit_id!} residenceId={item.residence_id} />
      )}

      <dl className={styles.facts}>
        <div><dt>Quanto spesso</dt><dd>{frequencyMonths == null ? 'Non indicato' : capital(formatFrequency(frequencyMonths))}</dd></div>
        {obligationType && <div><dt>Tipo</dt><dd>{OBLIGATION_LABELS[obligationType]}</dd></div>}
        {mode !== 'promemoria' && (
          <div><dt>Ultima volta</dt><dd>
            {completionsError ? 'Non disponibile' : completions?.[0] ? <time dateTime={completions[0].completed_at}>{formatDate(completions[0].completed_at)}</time> : 'Mai registrata'}
          </dd></div>
        )}
      </dl>

      <div className={styles.infoGrid}>
        {showGuideCard && guideContent && (
          <section aria-labelledby="guide-available-title" className={styles.guideBox}>
            <h2 id="guide-available-title">Cosa sapere</h2>
            <ul>{guideContent.steps.map(step => <li key={step.title}>{step.title}</li>)}</ul>
            <Link href={`/manutenzioni/${item.id}/guida`} className={styles.quiet}>
              <BookOpen aria-hidden="true" size={18} /> Leggi la guida
            </Link>
          </section>
        )}
        <div className={styles.infoList}>
          <InfoSection title="Chi la fa">{tpl?.who_does_it?.trim() || 'Le indicazioni su chi esegue l’intervento non sono ancora disponibili.'}</InfoSection>
          {tpl?.why_it_matters?.trim() && <InfoSection title="Perché serve">{tpl.why_it_matters}</InfoSection>}
          {tpl?.what_to_keep?.trim() && <InfoSection title="Cosa conservare">{tpl.what_to_keep}</InfoSection>}
          {isAdmin && tpl?.technical_notes?.trim() && <InfoSection title="Dettagli tecnici">{tpl.technical_notes}</InfoSection>}
        </div>
      </div>

      <div className="space-y-5">
        {/* Garanzia */}
        {item.warranty_info && (
          <div className="bg-brand-light rounded-xl p-4 flex gap-3">
            <ShieldCheck className="w-5 h-5 text-brand-medium flex-shrink-0 mt-0.5" strokeWidth={1.6} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-brand-dark mb-1">Garanzia collegata</p>
              <p className="text-base text-brand-dark leading-relaxed break-words">{item.warranty_info}</p>
            </div>
          </div>
        )}

        {/* Fornitore — dato interno del costruttore, mai al residente né all'amministratore */}
        {supplier && profile.role === 'super_admin' && (
          <div className="bg-surface rounded-xl border border-border p-4 flex gap-3">
            <Wrench className="w-5 h-5 text-text-secondary flex-shrink-0 mt-0.5" strokeWidth={1.6} />
            <div className="flex-1">
              <p className="text-sm font-semibold text-text-secondary mb-1">Installato da</p>
              <p className="text-sm font-medium text-text-primary">{supplier.name}</p>
              {supplier.phone && (
                <a href={`tel:${supplier.phone}`} className="flex items-center gap-1 text-sm text-brand-medium mt-1">
                  <Phone className="w-3.5 h-3.5" strokeWidth={1.6} />
                  {supplier.phone}
                </a>
              )}
            </div>
          </div>
        )}

        {/* Azioni amministratore */}
        {isAdminMode && isAdmin && (status === 'scaduta' || status === 'in_corso') && (
          <div className="bg-surface rounded-xl border border-border p-4 space-y-3">
            <p className="text-sm font-medium text-text-primary">Gestione amministratore</p>
            <N3AdminActions itemId={item.id} residenceId={item.residence_id} status={status} canRead={Boolean(process.env.ANTHROPIC_API_KEY?.trim())} />
          </div>
        )}

        {/* Storico */}
        {
          <section id="storico-interventi" aria-labelledby="history-title" className={styles.detailHistory}>
            <h2 id="history-title">Lavori registrati</h2>
            {completionsError ? (
              <p role="alert" className={styles.detailNotice}>Non è stato possibile caricare lo storico e gli allegati. Riprova ricaricando la pagina.</p>
            ) : (completions?.length ?? 0) === 0 && (
              <p className={styles.detailHistoryEmpty}>Nessun intervento registrato finora.</p>
            )}
            {!completionsError && <ol>
              {completions?.map(c => {
                const comp = c as {
                  id: string; completed_at: string
                  performed_by_name: string | null; notes: string | null
                  attachments: { id: string; file_name: string }[]
                }
                return (
                  <li key={comp.id} className={styles.detailHistoryRow}>
                    <span className={styles.detailHistoryDot} aria-hidden="true" />
                    <div className={styles.detailHistoryBody}>
                    <div className={styles.detailHistoryHead}>
                      <strong>
                        <time dateTime={comp.completed_at}>{formatDate(comp.completed_at)}</time>
                      </strong>
                      {comp.attachments?.length > 0 && (
                        <span className={styles.detailHint}>
                          {pluralize(comp.attachments.length, 'allegato', 'allegati')}
                        </span>
                      )}
                    </div>
                    {comp.performed_by_name && (
                      <p className={styles.detailHistoryBy}>
                        Eseguito da: {formatRegisteredBy(comp.performed_by_name, mode, null)}
                      </p>
                    )}
                    {comp.notes && (
                      <p className={styles.detailHistoryNote}>{comp.notes}</p>
                    )}
                    {comp.attachments?.length > 0 && (
                      <details className={styles.detailAttachments}>
                        <summary>Allegati registrati</summary>
                        <ul>
                          {comp.attachments.map(attachment => <li key={attachment.id} className="flex items-start gap-2"><FileText aria-hidden="true" className="h-4 w-4 shrink-0" /><span className="min-w-0 [overflow-wrap:anywhere]">{attachment.file_name}</span></li>)}
                        </ul>
                      </details>
                    )}
                    </div>
                  </li>
                )
              })}
            </ol>}
          </section>
        }

      </div>
      </div>
    </div>
  )
}
