import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/PageHeader'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth'
import { FornitoriManager } from '@/components/FornitoriManager'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import {
  SISTEMI, SISTEMA_LABELS, buildSupplierProposal, supplierVatNumberToWrite,
  type SupplierInstallationRef, type SupplierProposalCandidate, type Sistema,
} from '@/lib/document-classification'
import { resolveProposalInstaller } from '@/lib/document-overrides'
import { loadResidenceDocumentRows } from '@/lib/document-rows.server'
import { residentDocumentUrl } from '@/lib/resident-documents-view'
import { WhoDidWhat, type WorkRow } from './WhoDidWhat'

export const metadata: Metadata = { title: 'Chi ha fatto cosa' }

type Params = Promise<{ id: string }>

// Niente categories: il modello legacy non si legge più qui. L'etichetta
// diceva a schermo quello che "Lavori in questa residenza" dice meglio, e i fornitori
// creati dopo la 039 non ne hanno alcuna — le card risultavano disomogenee.
// La colonna resta in DB: è la sorgente storica da cui la 039 fa il backfill.
type SupplierRow = {
  id: string
  name: string
  phone: string | null
  email: string | null
  vat_number: string | null
}

/** Lavori che in una casa ci sono sempre: se manca la ditta lo si dice, invece di tacere. */
const EXPECTED: readonly Sistema[] = ['idrico_sanitario', 'elettrico', 'termico', 'finiture']

export default async function FornitoriPage({ params }: { params: Params }) {
  const { id: residenceId } = await params
  const profile = await requireRole(['super_admin'], '/admin/manutenzioni')
  const supabase = await createClient()

  const { data: residence } = await supabase
    .from('residences')
    .select('id, name')
    .eq('id', residenceId)
    .single()

  if (!residence) notFound()

  // Due fonti, unite. suppliers.residence_id è la residenza di prima
  // creazione (039: "asse storico"), supplier_installations è il
  // collegamento vero — un fornitore creato altrove e collegato qui da
  // /admin/fornitori compare SOLO nella seconda. Leggere solo la prima
  // riproduce il bug diagnosticato (fornitori collegati altrove invisibili
  // qui); leggere solo la seconda ne crea uno peggiore, perché non tutti i
  // fornitori con residence_id = qui hanno necessariamente un collegamento.
  const [{ data: byResidenceId, error: residenceSuppliersError }, { data: installationRows, error: installationsError }, { data: allSuppliers, error: suppliersError }, documents] = await Promise.all([
    supabase
      .from('suppliers')
      .select('id, name, phone, email, vat_number')
      .eq('residence_id', residenceId),
    supabase
      .from('supplier_installations')
      .select('supplier_id, sistema, source, source_document_id, suppliers(id, name, phone, email, vat_number)')
      .eq('residence_id', residenceId),
    // Anagrafica di tutta l'impresa: la ditta di un documento può essere nata su un'altra residenza.
    supabase.from('suppliers').select('id, name, vat_number').eq('builder_id', profile.builder_id!),
    loadResidenceDocumentRows(supabase, residenceId),
  ])

  for (const [what, error] of Object.entries({ residenceSuppliersError, installationsError, suppliersError, documenti: documents.error })) {
    if (error) console.error(`[fornitori] lettura ${what} fallita`, { residenceId, error })
  }

  const suppliersById = new Map<string, SupplierRow>()
  for (const s of byResidenceId ?? []) suppliersById.set(s.id, s)

  const installedSystemsBySupplier = new Map<string, Sistema[]>()
  // Fornitori con almeno un collegamento QUI nato da una dichiarazione di
  // conformità confermata (source = 'documento', scritto solo da
  // confirmSupplierProposal). "Almeno uno", non "tutti": un fornitore può
  // avere su questa residenza un lavoro inserito a mano e uno da DiCo.
  const addedFromDocumentHere = new Set<string>()
  for (const row of installationRows ?? []) {
    const supplier = normalizeEmbed<SupplierRow>(row.suppliers)
    if (!supplier) continue
    suppliersById.set(supplier.id, supplier)
    const list = installedSystemsBySupplier.get(supplier.id) ?? []
    list.push(row.sistema as Sistema)
    installedSystemsBySupplier.set(supplier.id, list)
    if (row.source === 'documento') addedFromDocumentHere.add(supplier.id)
  }

  // Un solo array alimenta sia il contatore sia la lista dentro
  // FornitoriManager (suppliers.length e suppliers.map): l'unione avviene
  // qui, una volta sola, non in due punti che potrebbero divergere.
  const suppliers = [...suppliersById.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(s => ({
      id: s.id,
      name: s.name,
      phone: s.phone,
      email: s.email,
      vatNumber: s.vat_number,
      installedSystemsHere: installedSystemsBySupplier.get(s.id) ?? [],
      addedFromDocumentHere: addedFromDocumentHere.has(s.id),
    }))

  // Confermate, poi quelle lette nei documenti e non ancora confermate. Le regole
  // della proposta sono le stesse del pannello Documenti: qui cambia solo dove si vede.
  const pathOf = new Map(documents.docs.map(d => [d.id, d.storage_path]))
  const urlOf = (id: string | null) => { const path = id ? pathOf.get(id) : undefined; return path ? residentDocumentUrl(path, true) : null }
  const works: (WorkRow & { sistema: Sistema })[] = (installationRows ?? []).flatMap(row => {
    const supplier = normalizeEmbed<SupplierRow>(row.suppliers)
    const sistema = row.sistema as Sistema
    return supplier ? [{
      key: `${supplier.id}-${sistema}`, sistema, work: SISTEMA_LABELS[sistema], company: supplier.name, pending: null,
      source: row.source === 'documento' ? 'Dichiarazione di conformità, letta da CasaZero.' : 'Scritta da voi', documentUrl: urlOf(row.source_document_id as string | null),
    }] : []
  })
  // Con una lettura fallita una proposta sarebbe sbagliata: meglio nessuna.
  const readable = !installationsError && !suppliersError && !documents.error
  if (readable) {
    for (const d of documents.docs) {
      const installer = resolveProposalInstaller(d.doc_type, d.extracted_metadata, d.overrides, null)
      const p = buildSupplierProposal({
        docType: d.doc_type, sistema: d.sistema, ragioneSociale: installer.ragioneSociale, partitaIva: installer.partitaIva,
        fornitori: (allSuppliers ?? []) as SupplierProposalCandidate[], installazioni: (installationRows ?? []) as unknown as SupplierInstallationRef[],
      })
      if (p.kind !== 'per_piva' && p.kind !== 'simile_per_nome' && p.kind !== 'nessun_match') continue
      const company = p.kind === 'nessun_match' ? p.ragioneSociale : p.supplier.name
      const key = `${company}-${p.sistema}`
      if (works.some(w => w.key === key)) continue
      works.push({
        key, sistema: p.sistema, work: SISTEMA_LABELS[p.sistema], company, source: 'Dichiarazione di conformità, letta da CasaZero.', documentUrl: urlOf(d.id),
        pending: {
          documentId: d.id,
          expected: p.kind === 'nessun_match'
            ? { kind: p.kind, sistema: p.sistema, supplierId: null, vatNumber: supplierVatNumberToWrite(p) }
            : { kind: p.kind, sistema: p.sistema, supplierId: p.supplier.id, vatNumber: supplierVatNumberToWrite(p) },
          note: p.kind === 'nessun_match' ? 'Non è ancora tra le vostre ditte: confermando la aggiungi.'
            : p.kind === 'simile_per_nome' ? `Nel documento si chiama ${p.ragioneSociale}: controlla che sia la stessa.` : 'Riconosciuta dalla partita IVA.',
        },
      })
    }
    for (const sistema of EXPECTED) if (!works.some(w => w.sistema === sistema)) works.push({ key: sistema, sistema, work: SISTEMA_LABELS[sistema], company: null, source: '', documentUrl: null, pending: null })
  }
  works.sort((a, b) => SISTEMI.indexOf(a.sistema) - SISTEMI.indexOf(b.sistema))

  return (
    <>
      <PageHeader
        back={{ href: `/admin/residences/${residenceId}`, label: residence.name }}
        title="Chi ha fatto cosa"
        description="CasaZero legge le ditte dai documenti che carichi. Le confermi tu, e poi te le propone quando arriva una segnalazione."
        className="mb-6"
      />

      {readable ? <WhoDidWhat rows={works.map(({ sistema: _sistema, ...w }) => w)} /> : (
        <p role="alert" className="bg-surface rounded-xl border border-border p-6 text-sm">Non è stato possibile leggere tutte le ditte. Riprova tra poco.</p>
      )}

      <h2 className="text-lg font-semibold text-text-primary mt-10 mb-4">Contatti delle ditte</h2>
      <FornitoriManager
        scope={{ kind: 'residence', residenceId }}
        suppliers={suppliers}
      />
    </>
  )
}
