import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Eye } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth'
import { PageHeader } from '@/components/PageHeader'
import { formatDateIT } from '@/lib/formatDate'
import { unitLabelWithPrefix } from '@/lib/formatUnitLabel'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { SISTEMA_LABELS, type Sistema } from '@/lib/document-classification'
import { loadTicket, residentNames } from '@/lib/tickets.server'
import {
  HANDLER_LABELS, TICKET_SELECT, awaitsConfirmation, canHandle, firstName, formatInstantIT, isOpenTicket, staffView, ticketEventView,
  ticketHeadline, ticketStatusView, ticketTitle, type TicketAssignee, type TicketReminder, type TicketRow,
} from '@/lib/tickets'
import { nowIT, slotLabel } from '@/lib/ticket-visits'
import { askMessage, confirmedMessage, senderName } from '@/lib/supplier-message'
import { guessSistema, supplierChoices, type SupplierLink } from '@/lib/ticket-supplier'
import { residentDocumentUrl } from '@/lib/resident-documents-view'
import { buttonVariants } from '@/components/ui/Button'
import { QueueBadge } from '../QueueBadge'
import { Photos, ReminderBox, TicketDesk, type News } from './TicketDesk'
import { GroupBox, HandOver, SistemaPicker, type Linkable } from './TicketTools'

export const metadata: Metadata = { title: 'Segnalazione' }

type Supplier = { name: string; phone: string | null }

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

  const { ticket: t, events, photos, eventPhotos, photosMissing } = detail
  const now = nowIT()
  const mine = canHandle(t, profile.role)
  const open = isOpenTicket(t.status)
  const common = t.scope === 'parti_comuni'

  const [unitResult, residenceResult, siblingsResult, groupsResult, installsResult, adminResult, reminderResult, deskResult, suppliersResult, builderResult] = await Promise.all([
    t.unit_id ? supabase.from('units').select('label, delivery_date').eq('id', t.unit_id).maybeSingle() : null,
    supabase.from('residences').select('name, address').eq('id', t.residence_id).maybeSingle(),
    common ? supabase.from('tickets').select(TICKET_SELECT).eq('residence_id', t.residence_id).eq('scope', 'parti_comuni').neq('id', t.id) : null,
    common ? supabase.from('ticket_groups').select('id, title').eq('residence_id', t.residence_id) : null,
    // Fornitori: dato interno dell'impresa, mai letto per l'amministratore.
    isBuilder ? supabase.from('supplier_installations').select('sistema, source, suppliers(name, phone), documents(storage_path)').eq('residence_id', t.residence_id) : null,
    isBuilder && common ? supabase.from('admin_assignments').select('id', { count: 'exact', head: true }).eq('residence_id', t.residence_id) : null,
    mine ? supabase.from('ticket_reminders').select('text, due_date').eq('ticket_id', t.id).maybeSingle() : null,
    mine ? supabase.from('ticket_desk').select('assignee_name, assignee_phone, assignee_reply, declined_name').eq('ticket_id', t.id).maybeSingle() : null,
    isBuilder && mine ? supabase.from('suppliers').select('name, phone').order('name') : null,
    mine && profile.builder_id ? supabase.from('builders').select('name').eq('id', profile.builder_id).maybeSingle() : null,
  ])
  for (const [what, r] of Object.entries({ unitResult, residenceResult, siblingsResult, groupsResult, installsResult, adminResult, reminderResult, deskResult, suppliersResult, builderResult })) {
    if (r?.error) console.error(`[segnalazione] lettura ${what} fallita`, { ticketId: t.id, error: r.error })
  }

  // Solo il nome, e solo per chi la segue: telefono ed email restano del residente.
  const residentName = mine && t.has_resident ? (await residentNames([t.id]))[t.id] ?? null : null

  const residenceName = (residenceResult.data?.name as string | undefined) ?? '—'
  const unitLabel = unitResult?.data?.label ? unitLabelWithPrefix(unitResult?.data.label as string) : '—'
  const assignee = (deskResult?.data ?? null) as TicketAssignee | null
  const here = ((installsResult?.data ?? []) as { sistema: string; source: string; suppliers: unknown; documents: unknown }[]).flatMap((i): SupplierLink[] => {
    const s = normalizeEmbed<Supplier>(i.suppliers)
    const path = normalizeEmbed<{ storage_path: string }>(i.documents)?.storage_path
    return s ? [{ name: s.name, phone: s.phone, sistema: i.sistema as Sistema, fromDocument: i.source === 'documento', documentUrl: path ? residentDocumentUrl(path, true) : null }] : []
  })
  // L'impianto lo indica chi segue; finché non lo fa si prova a capirlo dal testo.
  const sistema = (t.sistema as Sistema | null) ?? guessSistema(`${t.description} ${t.place}`)
  const choices = supplierChoices({ sistema, here, others: (suppliersResult?.data ?? []) as Supplier[], declined: assignee?.declined_name ?? null })
  const companies = { ...choices, why: choices.suggested ? `Ha lavorato a ${residenceName}` : null }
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
  const view = staffView({ ...t, reminder, residentName }, now)
  const last = (type: string) => events.findLast(e => e.event_type === type)?.payload.testo ?? null
  const fresh = t.resident_news ? events.findLast(e => e.event_type === (t.resident_news === 'risposta' ? 'risposta' : 'dettagli_aggiunti')) : undefined
  const news: News | null = fresh ? {
    answerTo: fresh.payload.domanda ?? null, text: fresh.payload.testo ?? null, cannot: fresh.payload.non_riesce === true,
    photos: eventPhotos[fresh.id] ?? [], when: formatInstantIT(fresh.created_at),
  } : null

  const base = { sender: senderName(profile.full_name, (builderResult?.data?.name as string | undefined) ?? null), residence: residenceName, problem: ticketHeadline(t), place: ticketTitle(t) }
  const fixed = t.visit_state === 'confermata' && t.appointment_date
    ? slotLabel({ data: t.appointment_date, dalle: t.appointment_time ?? '', alle: t.appointment_end ?? '' }) : null
  const message = fixed
    ? confirmedMessage({ ...base, when: fixed, address: [residenceResult.data?.address as string | null, residenceName, common ? null : unitLabel].filter(Boolean).join(', ') })
    : askMessage({ ...base, slots: (t.visit_slots ?? []).map(slotLabel) })
  const openGroups = allGroups.filter(g => siblings.some(s => s.group_id === g.id && isOpenTicket(s.status)))

  return (
    <>
      <PageHeader
        back={back}
        title={ticketHeadline(t)}
        description={`${ticketTitle(t)}, ${residenceName}${common ? t.unit_id ? `, segnalata da ${unitLabel}` : '' : `, ${unitLabel}`}. Segnalazione n. ${t.number}`}
        actions={<QueueBadge queue={view.queue} closedLabel={view.queue === 'chiuse' ? ticketStatusView(t, 'impresa', now).label : null} />}
        className="mb-6"
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] items-start">
        <div className="space-y-6 min-w-0">
          {mine && open ? (
            <TicketDesk ticket={t} now={now} residentName={residentName} residence={residenceName} assignee={assignee} companies={companies} message={message} news={news}
              reopenedNote={t.reopened ? { why: last('riaperta'), before: last('risolta') } : null} />
          ) : (
            <section className="bg-surface rounded-xl border border-border p-4 lg:p-6">
              <h2 className={`text-lg font-semibold break-words ${view.queue === 'in_ritardo' ? 'text-status-overdue' : 'text-text-primary'}`}>
                {open
                  ? view.text ?? 'Nessuno l’ha ancora presa in carico'
                  : awaitsConfirmation(t) ? 'Aspetti la risposta del residente' : t.confirmed_at ? 'Il residente ha confermato: è tutto a posto' : t.status === 'risolta' ? 'Risolta' : 'Chiusa senza intervento'}
              </h2>
              {!open && t.reply && <p className="text-sm text-neutral-600 mt-2 whitespace-pre-line break-words">{t.reply}</p>}
              <p className="text-sm text-neutral-500 mt-2">La segue: {HANDLER_LABELS[t.handler].toLowerCase()}</p>
              {!mine && (
                <p className="flex items-start gap-2 text-sm text-neutral-600 mt-4">
                  <Eye className="w-4 h-4 mt-0.5 flex-shrink-0" strokeWidth={1.6} aria-hidden="true" />
                  La segue {HANDLER_LABELS[t.handler].toLowerCase()}. Qui puoi solo guardare a che punto è.
                </p>
              )}
            </section>
          )}

          <Card title="Cosa è successo finora">
            <ol className="space-y-4">
              {[...events].reverse().map(e => {
                const view = ticketEventView(e, 'impresa')
                const detailText = e.event_type === 'impianto_indicato' && e.payload.sistema ? SISTEMA_LABELS[e.payload.sistema as Sistema] : view.detail
                return (
                  <li key={e.id} className="border-l-2 border-border pl-4">
                    <p className="text-sm font-medium text-neutral-900">{view.title}</p>
                    {detailText && <p className="text-sm text-neutral-600 whitespace-pre-line break-words">{detailText}</p>}
                    {eventPhotos[e.id] && <div className="mt-2"><Photos urls={eventPhotos[e.id]} /></div>}
                    <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">{formatInstantIT(e.created_at)}{e.actor_name ? ` · ${e.actor_name}` : ''}</p>
                  </li>
                )
              })}
            </ol>
          </Card>
        </div>

        <aside className="space-y-6 min-w-0">
          {mine && t.status === 'in_lavorazione' && <ReminderBox ticket={t} now={now} reminder={reminder} who={firstName(residentName) ?? 'Il residente'} />}

          <Card title={t.source === 'telefono' ? 'Il problema, raccontato a voce' : t.source === 'rapporto' ? 'Osservazione del tecnico' : 'Il problema'}>
            <p className="text-sm text-neutral-900 whitespace-pre-line break-words leading-relaxed">{t.description}</p>
            {photos.length > 0 && <div className="mt-4"><Photos urls={photos} /></div>}
            {photosMissing && <p className="text-xs text-neutral-500 mt-2">Alcune foto non si caricano in questo momento.</p>}
          </Card>

          {mine && t.source !== 'rapporto' && (
            <Card title="Residente">
              {t.has_resident ? (
                <p className="text-sm text-neutral-900">{residentName ?? 'Nome non indicato'}<span className="block text-neutral-600">{residenceName}, {unitLabel}</span></p>
              ) : <p className="text-sm text-neutral-500">Questa unità non ha un residente nel portale: gli aggiornamenti non arrivano a nessuno, avvisalo tu.</p>}
              {isBuilder && t.unit_id && (
                <Link href={`/admin/residences/${t.residence_id}/units/${t.unit_id}`} className={buttonVariants('secondary', 'default', 'mt-3')}>Apri la scheda di {unitLabel}</Link>
              )}
              {isBuilder && unitResult?.data?.delivery_date && <p className="text-xs text-neutral-500 mt-2">Consegnata il {formatDateIT(unitResult?.data.delivery_date as string)}</p>}
            </Card>
          )}

          {isBuilder && mine && open && <Card title="A quale impianto riguarda?"><SistemaPicker id={t.id} sistema={t.sistema} /></Card>}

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
