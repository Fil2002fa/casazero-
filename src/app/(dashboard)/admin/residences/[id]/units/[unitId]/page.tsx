import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronDown, FileText, Phone, Plus } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { PageHeader } from '@/components/PageHeader'
import { buttonVariants } from '@/components/ui/Button'
import { UnitLifecycleBadge } from '@/components/UnitLifecycleBadge'
import { SISTEMI, SISTEMA_LABELS, type Sistema } from '@/lib/document-classification'
import { loadResidenceDocumentRows } from '@/lib/document-rows.server'
import { residentDocumentUrl } from '@/lib/resident-documents-view'
import { formatDateIT } from '@/lib/formatDate'
import { unitLabelWithPrefix } from '@/lib/formatUnitLabel'
import { LIVE_STATUS_FIELDS, LIVE_STATUS_TEMPLATE_FIELDS } from '@/lib/maintenance-status'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { sortQueue } from '@/lib/tickets'
import { nowIT } from '@/lib/ticket-visits'
import { unitHasNoActiveAccount, unitLifecycleStatus } from '@/lib/unit-utils'
import { buildUnitSheet, type SheetDocument, type SheetItem, type SheetTone } from '@/lib/unit-sheet'
import { TicketTable } from '../../../../segnalazioni/TicketTable'
import { DeliveryCard } from './DeliveryCard'
import { TICKET_LIST_SELECT, toListRow, toTableRow } from '../../../../segnalazioni/rows'

export const metadata: Metadata = { title: 'Scheda unità' }

type Supplier = { id: string; name: string; phone: string | null; email: string | null }
type Member = { ended_at: string | null; is_primary: boolean; started_at: string | null; profiles: { full_name: string | null; phone: string | null } | null }

const TONE: Record<SheetTone, string> = {
  overdue: 'text-status-overdue', soon: 'text-status-inprogress', calm: 'text-neutral-500', reminder: 'text-status-reminder',
}
/** Impianti che di solito stanno dentro casa: se non risulta niente lo si dice, invece di tacere. */
const IN_HOME: readonly Sistema[] = ['elettrico', 'termico', 'gas', 'idrico_sanitario', 'vmc', 'fotovoltaico', 'spurghi', 'finiture']
const LINK = 'text-brand-dark underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-dark/20'

function Docs({ docs }: { docs: SheetDocument[] }) {
  return (
    <ul className="space-y-1">
      {docs.map(d => (
        <li key={d.key}>
          <a href={residentDocumentUrl(d.storagePath, true)} target="_blank" rel="noreferrer" className={cn(LINK, 'flex items-start gap-2 min-h-11 lg:min-h-0 py-1 text-sm no-underline hover:underline')}>
            <FileText className="w-4 h-4 mt-0.5 flex-shrink-0 text-neutral-500" strokeWidth={1.6} aria-hidden="true" />
            <span className="min-w-0"><span className="block break-words">{d.title}</span><span className="block text-xs text-neutral-500">{d.detail}</span></span>
          </a>
        </li>
      ))}
    </ul>
  )
}

export default async function SchedaUnitaPage({ params }: { params: Promise<{ id: string; unitId: string }> }) {
  const { id, unitId } = await params
  await requireRole(['super_admin'], '/admin')
  const supabase = await createClient()

  const { data: unit, error } = await supabase
    .from('units')
    .select('id, label, floor, delivery_date, residences(name), invites(expires_at, used_at), unit_members!left(ended_at, is_primary, started_at, profiles(full_name, phone))')
    .eq('id', unitId).eq('residence_id', id).maybeSingle()
  if (error && error.code !== '22P02') {
    console.error('[scheda unità] lettura fallita', { unitId, error })
    return <p role="alert" className="bg-surface rounded-xl border border-border p-6 text-sm">Non è stato possibile caricare la scheda. Riprova tra poco.</p>
  }
  if (!unit) notFound()

  const [docs, items, tickets, installs, completions] = await Promise.all([
    loadResidenceDocumentRows(supabase, id),
    supabase.from('maintenance_items')
      .select(`id, unit_id, frequency_months, ${LIVE_STATUS_FIELDS}, maintenance_templates!inner(${LIVE_STATUS_TEMPLATE_FIELDS}, title, category, frequency_months)`)
      .eq('unit_id', unitId),
    supabase.from('tickets').select(TICKET_LIST_SELECT).eq('unit_id', unitId),
    supabase.from('supplier_installations').select('sistema, suppliers(id, name, phone, email)').eq('residence_id', id),
    supabase.from('completions').select('id, completed_at, performed_by_name, maintenance_items(maintenance_templates(title))')
      .eq('unit_id', unitId).order('completed_at', { ascending: false }).limit(5),
  ])
  const failures = Object.entries({ items: items.error, tickets: tickets.error, installs: installs.error, completions: completions.error }).filter(([, e]) => e)
  if (failures.length > 0) console.error('[scheda unità] letture fallite', { unitId, failures })

  const now = nowIT()
  const today = now.slice(0, 10)
  const { systems, otherDocuments } = buildUnitSheet({ unitId, docs: docs.docs, items: (items.data ?? []) as unknown as SheetItem[], today })
  const suppliersOf = (s: Sistema) => ((installs.data ?? []) as { sistema: string; suppliers: unknown }[])
    .flatMap(i => { const x = i.sistema === s ? normalizeEmbed<Supplier>(i.suppliers) : null; return x ? [x] : [] })
  const members = (unit.unit_members ?? []) as unknown as Member[]
  const active = members.filter(m => m.ended_at === null)
  const ticketRows = sortQueue(((tickets.data ?? []) as unknown as Record<string, unknown>[]).map(toListRow), now).map(t => toTableRow(t, now))
  const missing = SISTEMI.filter(x => IN_HOME.includes(x) && !systems.some(y => y.sistema === x))
  const activeInvites = ((unit.invites ?? []) as { expires_at: string; used_at: string | null }[]).filter(i => !i.used_at && new Date(i.expires_at) > new Date()).length
  const history = (completions.data ?? []).map(c => ({
    id: c.id as string, date: c.completed_at as string, who: c.performed_by_name as string | null,
    title: normalizeEmbed<{ title: string }>(normalizeEmbed<{ maintenance_templates: unknown }>(c.maintenance_items)?.maintenance_templates)?.title ?? 'Manutenzione',
  }))

  return (
    <div className="space-y-8">
      <PageHeader
        back={{ href: `/admin/residences/${id}/units`, label: 'Unità e inviti' }}
        title={unitLabelWithPrefix(unit.label as string)}
        description={[normalizeEmbed<{ name: string }>(unit.residences)?.name, unit.floor !== null ? `Piano ${unit.floor}` : null, unit.delivery_date ? `Consegnata il ${formatDateIT(unit.delivery_date as string)}` : 'Non ancora consegnata'].filter(Boolean).join(' · ')}
        actions={
          <>
            <UnitLifecycleBadge lifecycle={unitLifecycleStatus(unit.delivery_date as string | null, members)} />
            <Link href={`/admin/segnalazioni/nuova?unita=${unitId}`} className={buttonVariants('secondary')}><Plus className="w-4 h-4 mr-2" strokeWidth={1.6} aria-hidden="true" />Nuova segnalazione</Link>
          </>
        }
      />

      {(failures.length > 0 || docs.error) && (
        <p role="alert" className="bg-surface rounded-xl border border-border p-4 text-sm">Non è stato possibile caricare tutti i dati di questa scheda. Riprova tra poco.</p>
      )}

      {ticketRows.length > 0 && (
        <section aria-label="Segnalazioni">
          <h2 className="text-lg font-semibold text-text-primary mb-3">Segnalazioni</h2>
          <TicketTable rows={ticketRows} />
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] items-start">
        <div className="space-y-6 min-w-0">
      <section aria-label="Impianti">
        <h2 className="text-lg font-semibold text-text-primary mb-3">Impianti</h2>
        {systems.length === 0 ? (
          <p className="bg-surface rounded-xl border border-border px-6 py-6 text-center text-sm text-neutral-500">Compaiono qui quando carichi i documenti o parte il piano di manutenzione.</p>
        ) : (
          <div className="bg-surface rounded-xl border border-border divide-y divide-border overflow-hidden">
            {systems.map(s => {
              const suppliers = suppliersOf(s.sistema)
              // L'installatore letto dal documento si mostra solo se non è già un fornitore collegato.
              const unlinked = s.installers.filter(n => !suppliers.some(x => x.name.trim().toLowerCase() === n.trim().toLowerCase()))
              return (
                <details key={s.sistema} className="group min-w-0">
                  <summary className="flex flex-wrap items-center gap-x-4 gap-y-1 min-h-14 px-4 lg:px-6 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:bg-background focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-brand-dark/20">
                    <span className="flex-1 min-w-40">
                      <span className="block text-sm font-medium text-neutral-900">{SISTEMA_LABELS[s.sistema]}</span>
                      <span className="block text-xs text-neutral-500">{suppliers.map(x => x.name).join(', ') || unlinked.join(', ') || 'Chi l’ha fatto non è indicato'}</span>
                    </span>
                    {s.maintenance[0] && <span className={cn('text-xs tabular-nums', TONE[s.maintenance[0].tone])}>{s.maintenance[0].label}</span>}
                    <span className="text-xs text-neutral-500">{s.documents.length === 0 ? 'Nessun documento' : s.documents.length === 1 ? '1 documento' : `${s.documents.length} documenti`}</span>
                    <ChevronDown className="w-4 h-4 text-neutral-500 transition-transform group-open:rotate-180" strokeWidth={1.6} aria-hidden="true" />
                  </summary>
                  <div className="px-4 lg:px-6 pb-5 space-y-4">
                  <div>
                    <p className="text-[13px] font-medium text-neutral-500 mb-1">Chi l’ha fatto</p>
                    {suppliers.map(x => (
                      <p key={x.id} className="text-sm text-neutral-900 break-words">
                        {x.name}{x.phone && <> · <a href={`tel:${x.phone.replace(/[^\d+]/g, '')}`} className={LINK}>{x.phone}</a></>}
                      </p>
                    ))}
                    {unlinked.map(n => <p key={n} className="text-sm text-neutral-900 break-words">{n} <span className="text-neutral-500">(dal documento)</span></p>)}
                    {suppliers.length === 0 && unlinked.length === 0 && (
                      <p className="text-sm text-neutral-500">Non indicato. <Link href={`/admin/residences/${id}/fornitori`} className={LINK}>Collega un fornitore</Link></p>
                    )}
                  </div>
                  {s.maintenance.length > 0 && (
                    <div>
                      <p className="text-[13px] font-medium text-neutral-500 mb-1">Manutenzioni</p>
                      <ul className="space-y-1">
                        {s.maintenance.map(m => (
                          <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                            <Link href={`/admin/manutenzioni/${m.id}`} className={cn(LINK, 'min-h-11 lg:min-h-0 inline-flex items-center no-underline hover:underline text-neutral-900 min-w-0 break-words')}>{m.title}</Link>
                            <span className={cn('text-xs tabular-nums', TONE[m.tone])}>{m.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div>
                    <p className="text-[13px] font-medium text-neutral-500 mb-1">Documenti</p>
                    {s.documents.length > 0 ? <Docs docs={s.documents} /> : (
                      <p className="text-sm text-neutral-500">Nessuno. <Link href={`/admin/residences/${id}/documenti`} className={LINK}>Carica</Link></p>
                    )}
                  </div>
                  </div>
                </details>
              )
            })}
          </div>
        )}
        {missing.length > 0 && (
          <p className="mt-3 text-sm text-neutral-500">
            Non risulta ancora niente su: {missing.map(x => SISTEMA_LABELS[x].replace(/^Impianto /, '').toLowerCase().replace('vmc', 'VMC')).join(', ')}. Se in questa casa c’è, <Link href={`/admin/residences/${id}/documenti`} className={LINK}>carica un documento</Link>.
          </p>
        )}
      </section>


        <section aria-label="Ultimi interventi" className="bg-surface rounded-xl border border-border p-4 lg:p-6 min-w-0">
          <h2 className="text-sm font-medium text-neutral-900 mb-3">Ultimi interventi registrati</h2>
          {history.length > 0 ? (
            <ul className="space-y-3">
              {history.map(h => (
                <li key={h.id} className="text-sm"><p className="text-neutral-900 break-words">{h.title}</p><p className="text-xs text-neutral-500 tabular-nums">{formatDateIT(h.date)}{h.who ? ` · ${h.who}` : ''}</p></li>
              ))}
            </ul>
          ) : <p className="text-sm text-neutral-500">Ancora nessun intervento nel fascicolo.</p>}
          <Link href={`/admin/residences/${id}/fascicolo`} className={cn(LINK, 'inline-flex items-center min-h-11 lg:min-h-0 mt-3 text-sm')}>Apri il fascicolo</Link>
        </section>
        </div>

        <aside className="space-y-6 min-w-0">
      <section aria-label="Residenti" className="bg-surface rounded-xl border border-border p-4 lg:p-6">
        <h2 className="text-sm font-medium text-neutral-900 mb-3">Chi ci abita</h2>
        {active.length === 0 ? (
          <p className="text-sm text-neutral-500">{unit.delivery_date ? 'Nessun residente. ' : 'Nessun residente. Prima registra la consegna, poi '}<Link href={`/admin/residences/${id}/units`} className={LINK}>{unit.delivery_date ? 'Invitalo da Unità e inviti' : 'invitalo da Unità e inviti'}</Link></p>
        ) : (
          <ul className="flex flex-wrap gap-x-8 gap-y-3">
            {active.map((m, i) => (
              <li key={i} className="text-sm">
                <p className="text-neutral-900">{m.profiles?.full_name ?? 'Nome non indicato'}</p>
                {m.profiles?.phone && (
                  <a href={`tel:${m.profiles.phone.replace(/[^\d+]/g, '')}`} className={cn(LINK, 'inline-flex items-center gap-2 min-h-11 lg:min-h-6')}>
                    <Phone className="w-4 h-4" strokeWidth={1.6} aria-hidden="true" />{m.profiles.phone}
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
          <DeliveryCard
            unit={{ id: unitId, label: unit.label as string, floor: unit.floor as number | null, deliveryDate: unit.delivery_date as string | null }}
            residenceId={id} appUrl={process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'}
            hasNoActiveAccount={unitHasNoActiveAccount(members)} activeInviteCount={activeInvites}
          />
          <section aria-label="Altri documenti" className="bg-surface rounded-xl border border-border p-4 lg:p-6 min-w-0">
          <h2 className="text-sm font-medium text-neutral-900 mb-3">Altri documenti</h2>
          {otherDocuments.length > 0 ? <Docs docs={otherDocuments} /> : <p className="text-sm text-neutral-500">Nessun altro documento.</p>}
          <Link href={`/admin/residences/${id}/documenti`} className={cn(LINK, 'inline-flex items-center min-h-11 lg:min-h-0 mt-3 text-sm')}>Tutti i documenti della residenza</Link>
        </section>
        </aside>
      </div>
    </div>
  )
}
