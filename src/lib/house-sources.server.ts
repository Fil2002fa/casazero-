/**
 * Fonti in cui un residente può cercare: i documenti del costruttore che vede
 * e il piano di manutenzione della sua casa.
 *
 * PERIMETRO: l'elenco dei documenti viene dal client di SESSIONE (RLS su
 * documents), e in più si tiene solo ciò che è dell'unità o della residenza. Il
 * service client legge file e testi SOLO per gli id di quell'elenco.
 * I documenti caricati dal residente restano fuori: sono privati.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/admin'
import { SISTEMA_LABELS } from '@/lib/document-classification'
import { loadResidenceDocumentRows } from '@/lib/document-rows.server'
import { hasPdfMagicBytes } from '@/lib/document-upload'
import { groupHomeDocuments, homeDocumentTitle } from '@/lib/home-documents'
import type { SearchSource } from '@/lib/house-search'
import { LIVE_STATUS_FIELDS, LIVE_STATUS_TEMPLATE_FIELDS, isCountable, todayISO } from '@/lib/maintenance-status'
import { readPdfPages, type PdfPage } from '@/lib/pdf-text.server'
import { residentDocumentFacts } from '@/lib/resident-document-facts'
import { residentDocumentUrl } from '@/lib/resident-documents-view'
import { sheetMaintenance, type SheetItem } from '@/lib/unit-sheet'

const MAX_FILE_BYTES = 25 * 1024 * 1024
const PARALLEL = 3
/** Tempo per leggere i PDF mai letti prima. I restanti si leggono alla ricerca successiva. */
const READ_BUDGET_MS = 20_000

type TextRow = { document_id: string; storage_path: string; status: 'ok' | 'scansione' | 'non_leggibile'; pages: PdfPage[] }
type PlanRow = SheetItem & { maintenance_templates: { description: string | null; why_it_matters: string | null; who_does_it: string | null; what_to_keep: string | null } | null }

export type HouseSources = {
  sources: SearchSource[]
  /** Documenti senza testo leggibile (scansioni, file rovinati): si nominano, non si nascondono. */
  unreadable: string[]
  /** Documenti non ancora letti per mancanza di tempo. */
  pending: number
}

async function readOne(svc: SupabaseClient, documentId: string, storagePath: string): Promise<TextRow | null> {
  const { data: blob, error } = await svc.storage.from('documents').download(storagePath)
  if (error || !blob) {
    // Guasto dello storage: non si salva niente, si riprova la volta dopo.
    console.error('[cerca] file non scaricabile', { documentId, error })
    return null
  }
  let row: TextRow = { document_id: documentId, storage_path: storagePath, status: 'non_leggibile', pages: [] }
  if (blob.size <= MAX_FILE_BYTES) {
    const data = await blob.arrayBuffer()
    if (hasPdfMagicBytes(data)) {
      const read = await readPdfPages(data)
      row = read.ok ? { ...row, status: 'ok', pages: read.pages } : { ...row, status: read.reason === 'scanned' ? 'scansione' : 'non_leggibile' }
    }
  }
  const { error: saveError } = await svc.from('document_texts').upsert({ ...row, extracted_at: new Date().toISOString() }, { onConflict: 'document_id' })
  if (saveError) console.error('[cerca] testo non salvato', { documentId, saveError })
  return row
}

export async function loadHouseSources(supabase: SupabaseClient, unit: { id: string; residenceId: string }): Promise<HouseSources | { error: true }> {
  const [docsResult, itemsResult] = await Promise.all([
    loadResidenceDocumentRows(supabase, unit.residenceId),
    supabase.from('maintenance_items')
      .select(`id, unit_id, frequency_months, ${LIVE_STATUS_FIELDS}, maintenance_templates!inner(${LIVE_STATUS_TEMPLATE_FIELDS}, title, category, frequency_months, description, why_it_matters, who_does_it, what_to_keep)`)
      .eq('unit_id', unit.id),
  ])
  if (docsResult.error || itemsResult.error) {
    if (itemsResult.error) console.error('[cerca] lettura piano fallita', { unitId: unit.id, error: itemsResult.error })
    return { error: true }
  }

  // Solo la versione più recente di ogni documento: cercare in quelle superate confonde.
  const docs = groupHomeDocuments(docsResult.docs.filter(d => d.unit_id === null || d.unit_id === unit.id)).map(g => g.latest)

  const svc = createServiceClient()
  const texts = new Map<string, TextRow>()
  if (docs.length > 0) {
    const { data, error } = await svc.from('document_texts').select('document_id, storage_path, status, pages').in('document_id', docs.map(d => d.id))
    if (error) {
      console.error('[cerca] lettura testi fallita', { unitId: unit.id, error })
      return { error: true }
    }
    for (const t of (data ?? []) as TextRow[]) texts.set(t.document_id, t)
  }

  const queue = docs.filter(d => texts.get(d.id)?.storage_path !== d.storage_path)
  for (const d of queue) texts.delete(d.id)
  const deadline = Date.now() + READ_BUDGET_MS
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let d = queue.shift(); d && Date.now() < deadline; d = queue.shift()) {
      const row = await readOne(svc, d.id, d.storage_path)
      if (row) texts.set(d.id, row)
    }
  }))

  const sources: SearchSource[] = []
  const unreadable: string[] = []
  let pending = 0
  for (const d of docs) {
    const text = texts.get(d.id)
    // "Manuale" da solo non dice di cosa: si aggiunge l'impianto.
    const title = [homeDocumentTitle(d), d.sistema ? SISTEMA_LABELS[d.sistema] : null].filter(Boolean).join(' · ')
    const facts = residentDocumentFacts(d).join('. ')
    const detail = homeDocumentTitle(d) !== d.title ? d.title : null
    if (!text) pending++
    else if (text.status !== 'ok') unreadable.push(title)
    // I dati già estratti (installatore, garanzia, classe) si cercano anche se il PDF è una scansione.
    const pages: SearchSource['pages'] = [...(text?.status === 'ok' ? text.pages : []), ...(facts ? [{ page: null, text: `${title}. ${facts}.` }] : [])]
    if (pages.length > 0) sources.push({ id: d.id, title, detail, href: residentDocumentUrl(d.storage_path, true), kind: 'documento', pages })
  }

  const today = todayISO()
  for (const i of (itemsResult.data ?? []) as unknown as PlanRow[]) {
    const t = i.maintenance_templates
    if (!t || !isCountable(i) || i.status === 'completata') continue
    const m = sheetMaintenance(i, today)
    sources.push({
      id: i.id, title: m.title, detail: 'Piano di manutenzione', href: `/manutenzioni/${i.id}`, kind: 'piano',
      pages: [{ page: null, text: [`${m.title}.`, `${m.label}.`, t.description, t.why_it_matters, t.who_does_it, t.what_to_keep].filter(Boolean).join('\n') }],
    })
  }
  return { sources, unreadable, pending }
}
