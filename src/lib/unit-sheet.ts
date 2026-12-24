/**
 * Scheda di un'unità, raggruppata per impianto: documenti, installatore e
 * manutenzioni di ciascuno. Logica pura, usata dalla scheda dell'impresa e da
 * "La mia casa" del residente; scripts/verify-unit-sheet.mjs la prova.
 *
 * L'installatore mostrato qui viene SOLO dai documenti che chi guarda può già
 * aprire. L'anagrafica fornitori è un dato interno dell'impresa: la aggiunge la
 * sua pagina, mai questo modulo.
 * Import relativi: vedi scripts/ts-resolve-hooks.mjs.
 */
import { SISTEMI, SISTEMA_LABELS, type Sistema } from './document-classification'
import { documentFacts, type DocRow } from './document-rows'
import { formatDateIT } from './formatDate'
import { formatFrequency } from './formatFrequency'
import { groupHomeDocuments, homeDocumentTitle } from './home-documents'
import { addDaysISO, LIST_STATE_LABELS, SOON_WINDOW_DAYS } from './maintenance-list'
import {
  isAwaitingDelivery, isCountable, isInCorso, isOverdueLive, resolveCompletionMode, resolveFrequencyMonths, type LiveStatusItem,
} from './maintenance-status'

/** maintenance_templates.category → impianto dei documenti e dei fornitori. */
const CATEGORY_SISTEMA: Record<string, Sistema> = {
  elettrico: 'elettrico', termico: 'termico', gas: 'gas', idrico: 'idrico_sanitario', antincendio: 'antincendio', ascensore: 'ascensore',
  fotovoltaico: 'fotovoltaico', ventilazione: 'vmc', vmc: 'vmc', coperture: 'coperture', spurghi: 'spurghi', finiture: 'finiture',
  sicurezza: 'sicurezza', accessi: 'accessi',
}

export function sistemaOfCategory(category: string | null | undefined): Sistema {
  return CATEGORY_SISTEMA[(category ?? '').trim().toLocaleLowerCase('it')] ?? 'altro'
}

export type SheetItem = LiveStatusItem & {
  id: string
  unit_id: string | null
  frequency_months: number | null
  maintenance_templates: (NonNullable<LiveStatusItem['maintenance_templates']> & {
    title: string; category: string; frequency_months: number | null
  }) | null
}

export type SheetTone = 'overdue' | 'soon' | 'calm' | 'reminder'
export type SheetMaintenance = { id: string; title: string; label: string; tone: SheetTone; dueISO: string | null }
export type SheetDocument = { key: string; title: string; detail: string; storagePath: string }
export type SheetSystem = {
  sistema: Sistema
  label: string
  installers: string[]
  documents: SheetDocument[]
  maintenance: SheetMaintenance[]
}

/**
 * Riga di manutenzione. Una promemoria non ha mai una data né parole di
 * scadenza (invariante di prodotto): esce solo la frequenza consigliata.
 */
export function sheetMaintenance(i: SheetItem, today: string): SheetMaintenance {
  const base = { id: i.id, title: i.maintenance_templates?.title ?? 'Manutenzione' }
  if (resolveCompletionMode(i) === 'promemoria') {
    return { ...base, label: `Consigliata ${formatFrequency(resolveFrequencyMonths(i))}`, tone: 'reminder', dueISO: null }
  }
  if (isAwaitingDelivery(i)) return { ...base, label: LIST_STATE_LABELS.in_attesa_consegna, tone: 'calm', dueISO: null }
  const due = i.next_due_date
  if (isOverdueLive(i, today)) return { ...base, label: `Scaduta il ${formatDateIT(due)}`, tone: 'overdue', dueISO: due }
  if (isInCorso(i)) return { ...base, label: 'Presa in carico', tone: 'soon', dueISO: due }
  return { ...base, label: due ? `Entro il ${formatDateIT(due)}` : '—', tone: due !== null && due <= addDaysISO(today, SOON_WINDOW_DAYS) ? 'soon' : 'calm', dueISO: due }
}

const TONE_ORDER: Record<SheetTone, number> = { overdue: 0, soon: 1, calm: 2, reminder: 3 }

function toSheetDocuments(docs: readonly DocRow[]): SheetDocument[] {
  return groupHomeDocuments(docs).map(({ key, latest }) => {
    const f = documentFacts(latest)
    return {
      key, title: homeDocumentTitle(latest), storagePath: latest.storage_path,
      detail: [
        f.oggetto,
        f.classeEnergetica ? `Classe ${f.classeEnergetica}` : null,
        f.validUntil ? `Valida fino al ${formatDateIT(f.validUntil)}` : null,
        latest.unit_id === null ? 'Tutta la residenza' : 'Di questa unità',
      ].filter(Boolean).join(' · '),
    }
  })
}

/**
 * @param docs  documenti dell'unità e della residenza, già filtrati dalla RLS
 * @param items manutenzioni; contano solo quelle dell'unità
 */
export function buildUnitSheet(input: { unitId: string; docs: readonly DocRow[]; items: readonly SheetItem[]; today: string }): {
  systems: SheetSystem[]
  otherDocuments: SheetDocument[]
} {
  // Difesa in più rispetto alla RLS: l'impresa legge tutta la residenza, e nella
  // scheda di un'unità i documenti delle altre non devono comparire.
  const docs = input.docs.filter(d => d.unit_id === null || d.unit_id === input.unitId)
  const items = input.items.filter(i => i.unit_id === input.unitId && isCountable(i) && i.status !== 'completata')

  const systems = SISTEMI.flatMap((sistema): SheetSystem[] => {
    const own = docs.filter(d => d.sistema === sistema)
    const maintenance = items
      .filter(i => sistemaOfCategory(i.maintenance_templates?.category) === sistema)
      .map(i => sheetMaintenance(i, input.today))
      .sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || (a.dueISO ?? '9').localeCompare(b.dueISO ?? '9') || a.title.localeCompare(b.title, 'it'))
    // Un documento che vale per tutta la residenza, da solo, non prova che
    // l'impianto sia in casa (l'ascensore ha un manuale, ma non è nell'unità).
    const inUnit = maintenance.length > 0 || own.some(d => d.unit_id === input.unitId)
    if (!inUnit) return []
    const installers = [...new Set(own.flatMap(d => { const n = documentFacts(d).installatore; return n ? [n] : [] }))]
    return [{ sistema, label: SISTEMA_LABELS[sistema], installers, documents: toSheetDocuments(own), maintenance }]
  })

  const shown = new Set(systems.map(s => s.sistema))
  return { systems, otherDocuments: toSheetDocuments(docs.filter(d => !d.sistema || !shown.has(d.sistema as Sistema))) }
}
