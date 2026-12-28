import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth'
import { PageHeader } from '@/components/PageHeader'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { pluralize } from '@/lib/pluralize'
import { canHandle, sortQueue } from '@/lib/tickets'
import { residentNames } from '@/lib/tickets.server'
import { nowIT } from '@/lib/ticket-visits'
import { StaffActions } from '../../StaffActions'
import { TicketTable } from '../../TicketTable'
import { TICKET_LIST_SELECT, toListRow, toTableRow } from '../../rows'

export const metadata: Metadata = { title: 'Pratica' }

export default async function PraticaPage({ params }: { params: Promise<{ groupId: string }> }) {
  const profile = await requireRole(['admin', 'super_admin'])
  const { groupId } = await params
  const supabase = await createClient()
  const [{ data: group, error }, { data, error: ticketsError }] = await Promise.all([
    supabase.from('ticket_groups').select('id, title, residences(name)').eq('id', groupId).maybeSingle(),
    supabase.from('tickets').select(TICKET_LIST_SELECT).eq('group_id', groupId),
  ])
  if (error?.code === '22P02' || (!error && !group)) notFound()
  const failure = error ?? ticketsError
  if (failure || !group) {
    console.error('[pratica] lettura fallita', { groupId, failure })
    return <p role="alert" className="bg-surface rounded-xl border border-border p-6 text-[15px] leading-normal">Non è stato possibile caricare la pratica. Riprova tra poco.</p>
  }

  const now = nowIT()
  const raw = (data ?? []) as unknown as Record<string, unknown>[]
  const names = await residentNames(raw.filter(t => canHandle(t as Parameters<typeof canHandle>[0], profile.role)).map(t => t.id as string))
  const rows = sortQueue(raw.map(t => toListRow(t, names)), now)
  const mine = rows.filter(t => canHandle(t, profile.role))
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: '/admin/segnalazioni', label: profile.role === 'super_admin' ? 'Post-vendita' : 'Parti comuni' }}
        title={group.title as string}
        description={`${normalizeEmbed<{ name: string }>(group.residences)?.name ?? '—'} · ${pluralize(rows.length, 'segnalazione', 'segnalazioni')}`}
      />
      {mine.length > 0 && (
        <section className="bg-surface rounded-xl border border-border p-4 lg:p-6">
          <h2 className="text-[15px] leading-normal font-medium text-neutral-900">Aggiorna tutte insieme</h2>
          <p className="text-[15px] leading-normal text-neutral-500 mt-1 mb-4">Ogni residente riceve la sua email, sulla sua segnalazione. Nessuno vede quelle degli altri.</p>
          <StaffActions groupId={groupId} statuses={mine.map(t => t.status)} />
        </section>
      )}
      {rows.length > 0 ? <TicketTable rows={rows.map(t => toTableRow(t, now))} label="Segnalazioni della pratica" /> : (
        <p className="bg-surface rounded-xl border border-border px-6 py-12 text-center text-[15px] leading-normal text-neutral-500">Nessuna segnalazione in questa pratica.</p>
      )}
    </div>
  )
}
