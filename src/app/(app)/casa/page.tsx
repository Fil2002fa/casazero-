import type { Metadata } from 'next'
import Link from 'next/link'
import { ChevronDown, ChevronRight, FileText, Search } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireProfile } from '@/lib/auth'
import { getActiveMembership } from '@/lib/resident-unit'
import { loadResidenceDocumentRows } from '@/lib/document-rows.server'
import { residentDocumentUrl } from '@/lib/resident-documents-view'
import { LIVE_STATUS_FIELDS, LIVE_STATUS_TEMPLATE_FIELDS, todayISO } from '@/lib/maintenance-status'
import { buildUnitSheet, type SheetDocument, type SheetItem, type SheetTone } from '@/lib/unit-sheet'
import { formatDateIT } from '@/lib/formatDate'
import { unitLabelWithPrefix } from '@/lib/formatUnitLabel'
import { pluralize } from '@/lib/pluralize'
import home from '../home.module.css'
import styles from './casa.module.css'

export const metadata: Metadata = { title: 'La mia casa' }

const TONE: Record<SheetTone, string> = {
  overdue: styles.overdue, soon: styles.soon, calm: styles.calm, reminder: styles.reminder,
}

function DocRows({ docs }: { docs: SheetDocument[] }) {
  return docs.map(d => (
    <a key={d.key} href={residentDocumentUrl(d.storagePath, true)} target="_blank" rel="noreferrer" className={styles.row}>
      <FileText size={17} strokeWidth={1.7} aria-hidden="true" className={styles.rowIcon} />
      <span className={styles.rowBody}><span className={styles.rowTitle}>{d.title}</span><span className={styles.rowSub}>{d.detail}</span></span>
      <ChevronRight size={15} aria-hidden="true" className={home.arrow} />
    </a>
  ))
}

export default async function CasaPage() {
  const profile = await requireProfile()
  const { data: membership, error: membershipError } = await getActiveMembership(profile.id)
  const unit = membership?.units as unknown as { id: string; label: string; delivery_date: string | null; residence_id: string } | null

  if (membershipError || !unit) {
    if (membershipError) console.error('[casa] lettura unità fallita', { profileId: profile.id, error: membershipError })
    return (
      <div className={`${home.home} pb-safe`}>
        <h1 className={home.pageTitle}>La mia casa<span>.</span></h1>
        <div className={home.empty}>
          <strong>{membershipError ? 'Casa non disponibile' : 'Nessuna casa collegata'}</strong>
          {membershipError ? 'Non è stato possibile caricarla. Riprova tra poco.' : 'Il tuo account non è ancora collegato a un appartamento.'}
        </div>
      </div>
    )
  }

  const supabase = await createClient()
  const [docs, items] = await Promise.all([
    loadResidenceDocumentRows(supabase, unit.residence_id),
    supabase.from('maintenance_items')
      .select(`id, unit_id, frequency_months, ${LIVE_STATUS_FIELDS}, maintenance_templates!inner(${LIVE_STATUS_TEMPLATE_FIELDS}, title, category, frequency_months)`)
      .eq('unit_id', unit.id),
  ])
  if (items.error) console.error('[casa] lettura manutenzioni fallita', { unitId: unit.id, error: items.error })
  const failed = docs.error !== null || items.error !== null
  const { systems, otherDocuments } = buildUnitSheet({
    unitId: unit.id, docs: docs.docs, items: (items.data ?? []) as unknown as SheetItem[], today: todayISO(),
  })

  return (
    <div className={`${home.home} pb-safe`}>
      <h1 className={home.pageTitle}>La mia casa<span>.</span></h1>
      <p className={home.lead}>
        {unitLabelWithPrefix(unit.label)}{unit.delivery_date ? `, consegnata il ${formatDateIT(unit.delivery_date)}` : ''}. Impianto per impianto: chi l’ha fatto, i documenti e cosa c’è da curare.
      </p>
      <Link href="/cerca" className={styles.search}><Search size={17} aria-hidden="true" /> Cerca nei documenti</Link>

      {failed && (
        <div className={home.empty} style={{ marginBottom: 14 }}>
          <strong>Manca qualche dato</strong>
          Non è stato possibile caricare tutto. Riprova tra poco.
        </div>
      )}

      {systems.map(s => (
        <details key={s.sistema} className={styles.system}>
          <summary>
            <span className={styles.sysBody}>
              <span className={styles.sysTitle}>{s.label}</span>
              <span className={styles.rowSub}>
                {[s.documents.length > 0 ? pluralize(s.documents.length, 'documento', 'documenti') : null, s.maintenance.length > 0 ? pluralize(s.maintenance.length, 'manutenzione', 'manutenzioni') : null].filter(Boolean).join(' · ')}
              </span>
            </span>
            {s.maintenance.some(m => m.tone === 'overdue') && <span className={`${home.chip} ${home.chipOverdue}`}>Da fare</span>}
            <ChevronDown size={18} aria-hidden="true" className={styles.chevron} />
          </summary>
          <div className={styles.content}>
            {s.installers.length > 0 && <p className={styles.installer}>Installato da <strong>{s.installers.join(', ')}</strong></p>}
            {s.maintenance.map(m => (
              <Link key={m.id} href={`/manutenzioni/${m.id}`} className={styles.row}>
                <span className={styles.rowBody}><span className={styles.rowTitle}>{m.title}</span><span className={`${styles.rowSub} ${TONE[m.tone]}`}>{m.label}</span></span>
                <ChevronRight size={15} aria-hidden="true" className={home.arrow} />
              </Link>
            ))}
            <DocRows docs={s.documents} />
            {s.documents.length === 0 && <p className={styles.none}>Nessun documento caricato per questo impianto.</p>}
          </div>
        </details>
      ))}

      {systems.length === 0 && !failed && (
        <div className={home.empty}><strong>Ancora vuota</strong>Gli impianti compaiono qui quando l’impresa carica i documenti o parte il piano di manutenzione.</div>
      )}

      {otherDocuments.length > 0 && (
        <section aria-label="Altri documenti">
          <div className={home.sectionHeader}><h2 className={home.sectionTitle}>Altri documenti</h2><span className={home.sectionCount}>{otherDocuments.length}</span></div>
          <div className={styles.box}><DocRows docs={otherDocuments} /></div>
        </section>
      )}
    </div>
  )
}
