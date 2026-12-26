import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth'
import { PageHeader } from '@/components/PageHeader'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { pluralize } from '@/lib/pluralize'
import { canHandle, sortQueue } from '@/lib/tickets'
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
    return <p role="alert" className="bg-surface rounded-xl border border-border p-6 text-sm">Non è stato possibile caricare la pratica. Riprova tra poco.</p>
  }

  const now = nowIT()
  const rows = sortQueue(((data ?? []) as unknown as Record<string, unknown>[]).map(toListRow), now)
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
          <h2 className="text-sm font-medium text-neutral-900">Aggiorna tutte insieme</h2>
          <p className="text-sm text-neutral-500 mt-1 mb-4">Ogni residente riceve la sua email, sulla sua segnalazione. Nessuno vede quelle degli altri.</p>
          <StaffActions groupId={groupId} statuses={mine.map(t => t.status)} today={now.slice(0, 10)} />
        </section>
      )}
      {rows.length > 0 ? <TicketTable rows={rows.map(t => toTableRow(t, now))} /> : (
        <p className="bg-surface rounded-xl border border-border px-6 py-12 text-center text-sm text-neutral-500">Nessuna segnalazione in questa pratica.</p>
      )}
    </div>
  )
}
