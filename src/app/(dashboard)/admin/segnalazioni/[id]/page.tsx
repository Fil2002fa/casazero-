import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Eye, Phone } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/admin'
import { requireRole } from '@/lib/auth'
import { PageHeader } from '@/components/PageHeader'
import { formatDateIT } from '@/lib/formatDate'
import { unitLabelWithPrefix } from '@/lib/formatUnitLabel'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { SISTEMA_LABELS, type Sistema } from '@/lib/document-classification'
import { loadTicket } from '@/lib/tickets.server'
import {
  HANDLER_LABELS, TICKET_SELECT, awaitsConfirmation, canHandle, formatInstantIT, isOpenTicket, staffView, ticketEventView,
  ticketStatusView, ticketTitle, type TicketReminder, type TicketRow,
} from '@/lib/tickets'
import { nowIT, slotLabel } from '@/lib/ticket-visits'
import { supplierMessage } from '@/lib/supplier-message'
import { buttonVariants } from '@/components/ui/Button'
import { QueueBadge } from '../QueueBadge'
import { ReminderBox, TicketDesk } from './TicketDesk'
import { GroupBox, HandOver, SistemaPicker, type Linkable } from './TicketTools'

export const metadata: Metadata = { title: 'Segnalazione' }

type Supplier = { id: string; name: string; phone: string | null; email: string | null }

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-surface rounded-xl border border-border p-4 lg:p-6">
      <h2 className="text-sm font-medium text-neutral-900 mb-3">{title}</h2>
      {children}
    </section>
  )
}

export default async function SegnalazioneDashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await requireRole(['admin', 'super_admin'])
  const isBuilder = profile.role === 'super_admin'
  const { id } = await params
  const supabase = await createClient()
  const detail = await loadTicket(supabase, id)
  if (detail === null) notFound()
  const back = { href: '/admin/segnalazioni', label: isBuilder ? 'Post-vendita' : 'Parti comuni' }
  if (detail === 'error') {
    return (
      <>
        <PageHeader back={back} title="Segnalazione" className="mb-6" />
        <p role="alert" className="bg-surface rounded-xl border border-border p-6 text-sm">Non è stato possibile caricarla. Riprova tra poco.</p>
      </>
    )
  }

  const { ticket: t, events, photos, photosMissing } = detail
  const now = nowIT()
  const mine = canHandle(t, profile.role)
  const open = isOpenTicket(t.status)
  const common = t.scope === 'parti_comuni'

  const [unitResult, residenceResult, siblingsResult, groupsResult, installsResult, adminResult, reminderResult] = await Promise.all([
    t.unit_id ? supabase.from('units').select('label, delivery_date').eq('id', t.unit_id).maybeSingle() : null,
    supabase.from('residences').select('name, address').eq('id', t.residence_id).maybeSingle(),
    common ? supabase.from('tickets').select(TICKET_SELECT).eq('residence_id', t.residence_id).eq('scope', 'parti_comuni').neq('id', t.id) : null,
    common ? supabase.from('ticket_groups').select('id, title').eq('residence_id', t.residence_id) : null,
    // Fornitori: dato interno dell'impresa, mai letto per l'amministratore.
    isBuilder ? supabase.from('supplier_installations').select('sistema, suppliers(id, name, phone, email)').eq('residence_id', t.residence_id) : null,
    isBuilder && common ? supabase.from('admin_assignments').select('id', { count: 'exact', head: true }).eq('residence_id', t.residence_id) : null,
    mine ? supabase.from('ticket_reminders').select('text, due_date').eq('ticket_id', t.id).maybeSingle() : null,
  ])
  for (const [what, r] of Object.entries({ unitResult, residenceResult, siblingsResult, groupsResult, installsResult, adminResult, reminderResult })) {
    if (r?.error) console.error(`[segnalazione] lettura ${what} fallita`, { ticketId: t.id, error: r.error })
  }

  // Contatto del residente: letto col service client solo dopo che la RLS ha
  // mostrato la segnalazione, e solo per chi la segue.
  let contact: { name: string | null; phone: string | null; email: string | null } | null = null
  if (mine) {
    const svc = createServiceClient()
    const { data: owner, error: ownerError } = await svc.from('tickets').select('created_by').eq('id', t.id).maybeSingle()
    if (ownerError) console.error('[segnalazione] lettura residente fallita', { ticketId: t.id, ownerError })
    if (owner?.created_by) {
      const [{ data: person }, { data: auth }] = await Promise.all([
        svc.from('profiles').select('full_name, phone').eq('id', owner.created_by).maybeSingle(),
        svc.auth.admin.getUserById(owner.created_by as string),
      ])
      contact = { name: person?.full_name ?? null, phone: person?.phone ?? null, email: auth.user?.email ?? null }
    }
  }

  const residenceName = (residenceResult.data?.name as string | undefined) ?? '—'
  const unitLabel = unitResult?.data?.label ? unitLabelWithPrefix(unitResult?.data.label as string) : '—'
  const installs = ((installsResult?.data ?? []) as { sistema: string; suppliers: unknown }[])
    .flatMap(i => { const s = normalizeEmbed<Supplier>(i.suppliers); return s ? [{ sistema: i.sistema, supplier: s }] : [] })
  const systemSuppliers = t.sistema ? installs.filter(i => i.sistema === t.sistema).map(i => i.supplier) : []
  const siblings = (siblingsResult?.data ?? []) as unknown as TicketRow[]
  const allGroups = (groupsResult?.data ?? []) as { id: string; title: string }[]
  const group = t.group_id ? allGroups.find(g => g.id === t.group_id) ?? null : null
  const linkable: Linkable[] = siblings
    .filter(s => s.group_id === null && isOpenTicket(s.status) && s.handler === t.handler)
    // prima quelle nello stesso punto: di solito sono lo stesso problema
    .sort((a, b) => Number(b.place === t.place) - Number(a.place === t.place) || b.created_at.localeCompare(a.created_at))
    .slice(0, 8)
    .map(s => ({ id: s.id, label: `n. ${s.number} · ${ticketTitle(s)}`, detail: s.description }))
  const reminder = (reminderResult?.data ?? null) as TicketReminder | null
  const view = staffView({ ...t, reminder }, now)
  const last = (type: string) => events.findLast(e => e.event_type === type)?.payload.testo ?? null
  const extra = events.filter(e => e.event_type === 'dettagli_aggiunti')
  const names = [...new Set((systemSuppliers.length > 0 ? systemSuppliers : installs.map(i => i.supplier)).map(s => s.name))]
  // Testo per chi va sul posto: solo con una visita fissata e un nome.
  const assignee = installs.map(i => i.supplier).find(s => s.name === t.assignee_name)
  const supplier = t.assignee_name && t.visit_state === 'confermata' && t.appointment_date ? {
    phone: assignee?.phone ?? null,
    message: supplierMessage({
      when: slotLabel({ data: t.appointment_date, dalle: t.appointment_time ?? '', alle: t.appointment_end ?? '' }),
      where: [residenceResult.data?.address as string | null, residenceName, common ? ticketTitle(t) : `${unitLabel}, ${ticketTitle(t)}`].filter(Boolean).join(', '),
      resident: common || !t.visit_access ? null : contact?.name ?? null, problem: t.description, sender: profile.full_name ?? null,
    }),
  } : null
  const openGroups = allGroups.filter(g => siblings.some(s => s.group_id === g.id && isOpenTicket(s.status)))

  return (
    <>
      <PageHeader
        back={back}
        title={ticketTitle(t)}
        description={`n. ${t.number} · ${residenceName} · ${common ? t.unit_id ? `Parti comuni, segnalata da ${unitLabel}` : 'Parti comuni' : unitLabel}`}
        actions={<QueueBadge queue={view.queue} closedLabel={view.queue === 'chiuse' ? ticketStatusView(t, 'impresa', now).label : null} />}
        className="mb-6"
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] items-start">
        <div className="space-y-6 min-w-0">
          {mine && open ? (
            <TicketDesk ticket={t} now={now} suppliers={names} contact={contact} supplier={supplier} hasReminder={reminder !== null} reopenedNote={t.reopened ? { why: last('riaperta'), before: last('risolta') } : null} />
          ) : (
            <section className="bg-surface rounded-xl border border-border p-4 lg:p-6">
              <h2 className={`text-lg font-semibold break-words ${view.queue === 'in_ritardo' ? 'text-status-overdue' : 'text-text-primary'}`}>
                {open
                  ? view.text ?? 'Nessuno l’ha ancora presa in carico'
                  : awaitsConfirmation(t) ? 'Aspetti la risposta del residente' : t.confirmed_at ? 'Il residente ha confermato: è tutto a posto' : t.status === 'risolta' ? 'Risolta' : 'Chiusa senza intervento'}
              </h2>
              {!open && t.reply && <p className="text-sm text-neutral-600 mt-2 whitespace-pre-line break-words">{t.reply}</p>}
              <p className="text-sm text-neutral-500 mt-2">La segue: {HANDLER_LABELS[t.handler].toLowerCase()}{t.assignee_name ? ` · Va sul posto: ${t.assignee_name}` : ''}</p>
              {!mine && (
                <p className="flex items-start gap-2 text-sm text-neutral-600 mt-4">
                  <Eye className="w-4 h-4 mt-0.5 flex-shrink-0" strokeWidth={1.6} aria-hidden="true" />
                  La segue {HANDLER_LABELS[t.handler].toLowerCase()}. Qui puoi solo guardare a che punto è.
                </p>
              )}
            </section>
          )}

          <Card title={t.source === 'telefono' ? 'Richiesta fatta a voce' : t.source === 'rapporto' ? 'Osservazione del tecnico' : 'Descrizione del residente'}>
            <p className="text-sm text-neutral-900 whitespace-pre-line break-words leading-relaxed">{t.description}</p>
            {photos.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mt-4">
                {photos.map((url, i) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer" aria-label={`Apri la foto ${i + 1}`}
                    className="block aspect-square rounded-lg overflow-hidden bg-background focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-dark/20">
                    {/* eslint-disable-next-line @next/next/no-img-element -- indirizzo firmato a tempo, non ottimizzabile */}
                    <img src={url} alt="" loading="lazy" className="w-full h-full object-cover" />
                  </a>
                ))}
              </div>
            )}
            {photosMissing && <p className="text-xs text-neutral-500 mt-2">Alcune foto non si caricano in questo momento.</p>}
            {extra.map(e => (
              <div key={e.id} className="mt-4 border-t border-border pt-4">
                <p className="text-xs text-neutral-500 tabular-nums">Aggiunto dal residente, {formatInstantIT(e.created_at)}</p>
                <p className="text-sm text-neutral-900 mt-1 whitespace-pre-line break-words">{e.payload.testo}</p>
              </div>
            ))}
          </Card>

          <Card title="Storico">
            <ol className="space-y-4">
              {events.map(e => {
                const view = ticketEventView(e)
                const detailText = e.event_type === 'impianto_indicato' && e.payload.sistema ? SISTEMA_LABELS[e.payload.sistema as Sistema] : view.detail
                return (
                  <li key={e.id} className="border-l-2 border-border pl-4">
                    <p className="text-sm font-medium text-neutral-900">{view.title}</p>
                    {detailText && <p className="text-sm text-neutral-600 whitespace-pre-line break-words">{detailText}</p>}
                    <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">{formatInstantIT(e.created_at)}{e.actor_name ? ` · ${e.actor_name}` : ''}</p>
                  </li>
                )
              })}
            </ol>
          </Card>
        </div>

        <aside className="space-y-6 min-w-0">
          {mine && t.source !== 'rapporto' && (
            <Card title="Residente">
              {contact ? (
                <div className="space-y-1 text-sm">
                  <p className="text-neutral-900">{contact.name ?? 'Nome non indicato'}</p>
                  {contact.phone && <a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`} className="flex items-center gap-2 min-h-11 lg:min-h-6 text-brand-dark underline underline-offset-2"><Phone className="w-4 h-4" strokeWidth={1.6} aria-hidden="true" />{contact.phone}</a>}
                  {contact.email && <a href={`mailto:${contact.email}`} className="flex items-center min-h-11 lg:min-h-6 text-brand-dark underline underline-offset-2 break-all">{contact.email}</a>}
                </div>
              ) : <p className="text-sm text-neutral-500">Questa unità non ha un residente nel portale: gli aggiornamenti non arrivano a nessuno, avvisalo tu.</p>}
              {isBuilder && (
                <Link href={`/admin/residences/${t.residence_id}/units/${t.unit_id}`} className={buttonVariants('secondary', 'default', 'mt-3')}>Apri la scheda di {unitLabel}</Link>
              )}
              {isBuilder && unitResult?.data?.delivery_date && <p className="text-xs text-neutral-500 mt-2">Consegnata il {formatDateIT(unitResult?.data.delivery_date as string)}</p>}
            </Card>
          )}

          {isBuilder && mine && (
            <Card title="A quale impianto riguarda?">
              <SistemaPicker id={t.id} sistema={t.sistema} />
              {t.sistema && (systemSuppliers.length > 0 ? (
                <ul className="mt-4 space-y-3">
                  {systemSuppliers.map(s => (
                    <li key={s.id} className="text-sm">
                      <p className="font-medium text-neutral-900">{s.name}</p>
                      {s.phone && <a href={`tel:${s.phone.replace(/[^\d+]/g, '')}`} className="flex items-center min-h-11 lg:min-h-6 text-brand-dark underline underline-offset-2">{s.phone}</a>}
                      {s.email && <a href={`mailto:${s.email}`} className="flex items-center min-h-11 lg:min-h-6 text-brand-dark underline underline-offset-2 break-all">{s.email}</a>}
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-3 text-sm text-neutral-500">Nessun fornitore collegato a questo impianto. <Link href={`/admin/residences/${t.residence_id}/fornitori`} className="text-brand-dark underline underline-offset-2">Aggiungilo</Link></p>)}
            </Card>
          )}

          {mine && t.status === 'in_lavorazione' && <ReminderBox ticket={t} now={now} reminder={reminder} />}

          {mine && common && (open || group) && (
            <Card title="Stesso problema, più segnalazioni">
              <GroupBox id={t.id} linkable={linkable} groups={openGroups}
                group={group ? { ...group, others: siblings.filter(s => s.group_id === group.id).length } : null} />
            </Card>
          )}

          {mine && common && open && (!isBuilder || (adminResult?.count ?? 0) > 0) && (
            <Card title="Chi la segue"><HandOver id={t.id} to={isBuilder ? 'amministratore' : 'impresa'} /></Card>
          )}
        </aside>
      </div>
    </>
  )
}
