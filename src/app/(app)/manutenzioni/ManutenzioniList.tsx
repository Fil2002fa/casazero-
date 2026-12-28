'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Building2, ChevronRight, Search, Wrench, Wind, Droplets, ShieldCheck, AlertTriangle, Clock, Check } from 'lucide-react'
import { PromemoriaBadge } from '@/components/ui/Badge'
import { AWAITING_DELIVERY_LABEL } from '@/lib/maintenance-status'
import { MODE_LABELS, OBLIGATION_LABELS } from '@/lib/maintenance-labels'
import styles from './maintenance-v5.module.css'
import { pluralize } from '@/lib/pluralize'
import { dateLongIT } from '@/lib/ticket-visits'
import { useIsDesktop } from '@/lib/useIsDesktop'
import { CompletionSheet } from './CompletionSheet'
import { FILTERS, GROUPS, RESIDENT_MODE_LABELS, inPlanOrder, listBucket, planHorizon, type Bucket, type ListItem } from './plan'

function dateLabel(value: string): string {
  return new Date(value.length === 10 ? `${value}T00:00:00Z` : value).toLocaleDateString('it-IT', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  })
}

function TaskIcon({ category, common }: { category: string; common: boolean }) {
  const name = category.toLocaleLowerCase('it')
  const Icon = /ventil|climat/.test(name) ? Wind : /idric|acqua/.test(name) ? Droplets
    : /sicurezza/.test(name) ? ShieldCheck : common ? Building2 : Wrench
  return <Icon aria-hidden="true" size={22} strokeWidth={1.8} />
}

/** Da computer: la data in una riga, al posto di etichette e tabella del telefono. */
function rowWhen(item: ListItem, bucket: Bucket): string | null {
  if (bucket === 'reminder') return null
  if (item.unitId === null && item.mode === 'amministratore' && bucket !== 'overdue') return RESIDENT_MODE_LABELS.amministratore
  if (bucket === 'delivery' || !item.nextDueDate) return AWAITING_DELIVERY_LABEL
  return bucket === 'overdue' ? `Scaduta il ${dateLongIT(item.nextDueDate)}` : bucket === 'progress' ? `In corso, prevista il ${dateLongIT(item.nextDueDate)}` : dateLongIT(item.nextDueDate)
}

export function ManutenzioniList({ items, today, residenceName, unitLabel, selectedId, onEmpty }: {
  items: ListItem[]
  today: string
  residenceName: string
  unitLabel: string
  /** Voce aperta a destra, da computer. */
  selectedId: string | null
  /** Nessuna voce in elenco: il dettaglio accanto non deve restare quello di prima. */
  onEmpty: (empty: boolean) => void
}) {
  const router = useRouter()
  const desktop = useIsDesktop()
  const [sheetItem, setSheetItem] = useState<ListItem | null>(null)
  const [filter, setFilter] = useState<typeof FILTERS[number]['key']>('all')
  const [query, setQuery] = useState('')
  const horizon = planHorizon(today)
  const classified = items.map(item => ({ item, bucket: listBucket(item, today, horizon) }))
  const unitItems = classified.filter(({ item }) => item.unitId !== null)
  const overdueCount = unitItems.filter(({ bucket }) => bucket === 'overdue').length
  const soonCount = unitItems.filter(({ bucket }) => bucket === 'soon').length
  const awaitingCount = unitItems.filter(({ bucket }) => bucket === 'delivery').length
  const progressCount = unitItems.filter(({ bucket }) => bucket === 'progress').length
  const attentionCount = overdueCount + soonCount
  const match = (which: typeof filter, words: string) => classified.filter(({ item, bucket }) => {
    const term = words.trim().toLocaleLowerCase('it')
    const matchesFilter = which === 'all' || (which === 'common' ? item.unitId === null
      : item.unitId !== null && (bucket === 'overdue' || bucket === 'soon'))
    const searchable = [item.title, item.category, item.unitId === null ? 'Parti comuni' : 'Appartamento',
      item.mode ? MODE_LABELS[item.mode] : '', item.mode ? RESIDENT_MODE_LABELS[item.mode] : '',
      item.obligationType ? OBLIGATION_LABELS[item.obligationType] : '']
    return matchesFilter && searchable.join(' ').toLocaleLowerCase('it').includes(term)
  })
  const filtered = match(filter, query)

  // Da computer elenco e dettaglio stanno insieme: se la voce aperta esce dall'elenco si apre la prima che resta.
  function narrow(which: typeof filter, words: string) {
    setFilter(which)
    setQuery(words)
    const rows = inPlanOrder(match(which, words))
    onEmpty(rows.length === 0)
    if (desktop && rows.length > 0 && !rows.some(r => r.item.id === selectedId)) router.replace(`/manutenzioni/${rows[0].item.id}`, { scroll: false })
  }

  return (
    <div className={styles.list}>
      <section aria-label="Riepilogo del tuo appartamento" className={styles.overview}>
        <p>La tua casa, oggi</p>
        <h2>
          {items.length === 0 ? 'Il piano non contiene ancora manutenzioni.'
            : attentionCount > 0 ? `${attentionCount === 1 ? 'C’è' : 'Ci sono'} ${pluralize(attentionCount, 'cosa', 'cose')} a cui pensare.`
            : awaitingCount > 0 ? 'Alcune voci attendono la consegna.'
            : progressCount > 0 ? 'Ci sono interventi in corso.'
            : unitItems.length === 0 ? 'Consulta le manutenzioni comuni.' : 'Tutto in regola.'}
        </h2>
        <div className={styles.counts}>
          <span><strong>{overdueCount}</strong> {overdueCount === 1 ? 'scaduta' : 'scadute'}</span>
          <span><strong>{soonCount}</strong> entro 30 giorni</span>
        </div>
        {awaitingCount > 0 && <p className={styles.deliveryNote}>Per le voci in attesa, le date partiranno dalla consegna registrata.</p>}
      </section>

      <div role="group" aria-label="Filtra le manutenzioni" className={styles.filters}>
        {FILTERS.map(option => (
          <button key={option.key} type="button" aria-pressed={filter === option.key} onClick={() => narrow(option.key, query)}
            className={styles.filter}>
            {option.label}
          </button>
        ))}
      </div>
      <div className={styles.search}>
        <Search aria-hidden="true" size={17} />
        <input type="search" aria-label="Cerca manutenzione" placeholder="Cerca una manutenzione" autoComplete="off" value={query} onChange={event => narrow(filter, event.target.value)} />
      </div>

      <div aria-live="polite" aria-atomic="true" className="sr-only">{pluralize(filtered.length, 'voce trovata', 'voci trovate')}</div>
      {[false, true].map(common => {
        const scoped = filtered.filter(({ item }) => (item.unitId === null) === common)
        if (!scoped.length) return null
        return (
          <section key={String(common)} aria-label={common ? 'Parti comuni' : 'Il tuo appartamento'}>
            <div className={styles.sectionHeader}>
              <h2>{common ? 'Parti comuni' : 'Il tuo appartamento'}</h2>
              <span>{pluralize(scoped.length, 'voce', 'voci')}</span>
            </div>
            {common && <p className={styles.commonHint}>Consultabili da te, gestite dall’amministratore.</p>}
            {GROUPS.map(group => {
              const rows = scoped.filter(({ bucket }) => bucket === group.key)
              if (!rows.length) return null
              return (
                <div key={group.key}>
                  <h3 className={styles.groupLabel}>{group.label}</h3>
                  <div>
                    {rows.map(({ item, bucket }) => (
                      <div key={item.id} className={styles.card}>
                        <Link href={`/manutenzioni/${item.id}`} scroll={!desktop} aria-current={item.id === selectedId ? 'true' : undefined} className={styles.cardLink}>
                          <div className={styles.cardTop}>
                            <span className={styles.symbol}>
                              <TaskIcon category={item.category} common={common} />
                            </span>
                            <div className={styles.cardBody}>
                              <h4>{item.title}</h4>
                              {rowWhen(item, bucket) && <p className={`${styles.rowWhen} ${bucket === 'overdue' ? styles.rowLate : ''}`}>{rowWhen(item, bucket)}</p>}
                              <p>{[item.category, common ? 'Parti comuni' : 'Appartamento'].filter(Boolean).join(' · ')}</p>
                            </div>
                            <ChevronRight aria-hidden="true" size={17} className={styles.arrow} />
                          </div>
                          <div className={styles.metadata}>
                            {bucket === 'reminder' ? <PromemoriaBadge frequencyMonths={item.frequencyMonths} className={styles.reminder} />
                              : bucket === 'delivery' ? <span className={styles.chip}>{AWAITING_DELIVERY_LABEL}</span>
                              : <span className={`${styles.chip} ${styles[bucket] ?? ''}`}>
                                {bucket === 'overdue' ? <AlertTriangle aria-hidden="true" size={12} /> : bucket === 'soon' || bucket === 'progress' ? <Clock aria-hidden="true" size={12} /> : <Check aria-hidden="true" size={12} />}
                                {bucket === 'overdue' ? 'Scaduta' : bucket === 'soon' ? 'Entro 30 giorni' : bucket === 'progress' ? 'In corso' : 'In programma'}
                              </span>}
                            {item.obligationType && <span className={`${styles.chip} ${styles[item.obligationType === 'A' ? 'legal' : item.obligationType === 'B' ? 'recommended' : 'advice']}`}>{OBLIGATION_LABELS[item.obligationType]}</span>}
                            {item.mode && <span className={styles.chip}>{RESIDENT_MODE_LABELS[item.mode]}</span>}
                          </div>
                          {bucket === 'delivery' ? <p className={styles.footHint}>Le date partiranno dalla consegna.</p>
                            : bucket !== 'reminder' && (
                              <dl className={styles.metaStrip}>
                                <div><dt>Prossima scadenza</dt><dd>{item.nextDueDate ? <time dateTime={item.nextDueDate}>{dateLabel(item.nextDueDate)}</time> : 'Non disponibile'}</dd></div>
                                <div><dt>Ultima esecuzione</dt><dd>{item.historyUnavailable ? 'Storico non disponibile' : item.lastCompletedAt ? <time dateTime={item.lastCompletedAt}>{dateLabel(item.lastCompletedAt)}</time> : 'Nessun intervento registrato'}</dd></div>
                              </dl>
                            )}
                        </Link>
                        {bucket === 'overdue' && item.mode === 'residente' && item.unitId !== null && (
                          <div className={styles.registration}><button type="button" className={styles.button} onClick={() => setSheetItem(item)}>Segna come fatta</button></div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </section>
        )
      })}
      {filtered.length === 0 && (
        <div className={styles.empty}>
          <Search size={24} aria-hidden="true" />
          <strong>{items.length ? 'Nessun risultato' : 'Nessuna manutenzione nel piano'}</strong>
          <p>{items.length ? 'Prova un altro termine o cambia filtro.' : 'Qui troverai le voci attive della tua casa.'}</p>
          {items.length > 0 && <button type="button" className={styles.button} onClick={() => narrow('all', '')}>Mostra tutte le voci</button>}
        </div>
      )}
      {sheetItem && (
        <CompletionSheet onClose={() => setSheetItem(null)} itemId={sheetItem.id} unitId={sheetItem.unitId!}
          residenceId={sheetItem.residenceId} title={sheetItem.title} residenceName={residenceName} unitLabel={unitLabel} />
      )}
    </div>
  )
}
