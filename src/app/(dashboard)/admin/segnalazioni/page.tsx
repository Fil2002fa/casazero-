import type { Metadata } from 'next'
import Link from 'next/link'
import { FolderKanban, Plus } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { PageHeader } from '@/components/PageHeader'
import { buttonVariants } from '@/components/ui/Button'
import { pluralize } from '@/lib/pluralize'
import { canHandle, needsStaff, queueKey, sortQueue } from '@/lib/tickets'
import { residentNames } from '@/lib/tickets.server'
import { nowIT } from '@/lib/ticket-visits'
import { TicketTable } from './TicketTable'
import { TICKET_LIST_SELECT, toListRow, toTableRow, type TicketListRow } from './rows'

export const metadata: Metadata = { title: 'Segnalazioni' }

type Filter = 'aperte' | 'chiuse' | 'altri'
const FILTERS: Filter[] = ['aperte', 'chiuse', 'altri']

export default async function SegnalazioniDashboardPage({ searchParams }: { searchParams: Promise<{ stato?: string; residenza?: string }> }) {
  const profile = await requireRole(['admin', 'super_admin'])
  const { stato, residenza } = await searchParams
  const isBuilder = profile.role === 'super_admin'
  const supabase = await createClient()

  // RLS: l'impresa vede le sue residenze, l'amministratore solo le parti comuni che segue.
  const [{ data, error }, groupsResult] = await Promise.all([
    supabase.from('tickets').select(TICKET_LIST_SELECT).order('created_at', { ascending: false }).limit(1000),
    supabase.from('ticket_groups').select('id, title, residence_id, created_at').order('created_at', { ascending: false }).limit(200),
  ])
  if (error) console.error('[segnalazioni] lettura coda fallita', { profileId: profile.id, error })
  if (groupsResult.error) console.error('[segnalazioni] lettura pratiche fallita', { profileId: profile.id, error: groupsResult.error })

  const raw = (data ?? []) as unknown as Record<string, unknown>[]
  // Il nome solo di chi si segue: è lo stesso perimetro della scheda.
  const names = await residentNames(raw.filter(t => canHandle(t as Parameters<typeof canHandle>[0], profile.role)).map(t => t.id as string))
  const all = raw.map(t => toListRow(t, names))
  const residences = [...new Map(all.map(t => [t.residence_id, t.residenceName])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'it'))
  const residenceId = residences.some(([id]) => id === residenza) ? residenza : undefined
  const now = nowIT()
  const filter: Filter = FILTERS.includes(stato as Filter) ? (stato as Filter) : 'aperte'

  // Contatori ed elenco dallo stesso array, con la stessa funzione.
  const scoped = all.filter(t => !residenceId || t.residence_id === residenceId)
  const mine = scoped.filter(t => canHandle(t, profile.role))
  const others = scoped.filter(t => !canHandle(t, profile.role))
  const inOpen = (t: TicketListRow) => queueKey(t, now) !== 'chiuse'
  const listOf = (f: Filter) => (f === 'altri' ? others : mine.filter(t => inOpen(t) === (f === 'aperte')))
  const listed = sortQueue(listOf(filter), now)
  // Un elenco solo, diviso in chi aspetta te e chi no: contatore di menu e "Da fare" usano la stessa regola.
  const sections = (filter === 'aperte'
    ? [
        { title: 'Da fare oggi', rows: listed.filter(t => needsStaff(queueKey(t, now))) },
        { title: 'In corso', rows: listed.filter(t => !needsStaff(queueKey(t, now))) },
      ]
    : [{ title: filter === 'chiuse' ? 'Chiuse' : isBuilder ? 'Seguite dall’amministratore' : 'Seguite dall’impresa', rows: listed }]
  ).filter(x => x.rows.length > 0)

  const href = (f: Filter, r = residenceId) => {
    const q = new URLSearchParams()
    if (f !== 'aperte') q.set('stato', f)
    if (r) q.set('residenza', r)
    return `/admin/segnalazioni${q.size ? `?${q}` : ''}`
  }
  const tabs: { key: Filter; label: string }[] = [
    { key: 'aperte', label: 'Aperte' },
    { key: 'chiuse', label: 'Chiuse' },
    ...(others.length > 0 || filter === 'altri' ? [{ key: 'altri' as const, label: isBuilder ? 'Seguite dall’amministratore' : 'Seguite dall’impresa' }] : []),
  ]
  const groups = (groupsResult.data ?? [])
    .map(g => ({ id: g.id as string, title: g.title as string, open: scoped.filter(t => t.group_id === g.id && queueKey(t, now) !== 'chiuse').length }))
    .filter(g => g.open > 0)

  return (
    <div className="space-y-6">
      <PageHeader
        title={isBuilder ? 'Post-vendita' : 'Parti comuni'}
        description={isBuilder ? undefined : 'I problemi segnalati nelle parti comuni delle tue residenze.'}
        actions={
          <Link href="/admin/segnalazioni/nuova" className={buttonVariants('primary')}>
            <Plus className="w-4 h-4 mr-2" strokeWidth={1.6} aria-hidden="true" /> Nuova segnalazione
          </Link>
        }
      />

      {error ? (
        <p role="alert" className="bg-surface rounded-xl border border-border p-6 text-[15px] leading-normal text-neutral-900">
          Non è stato possibile caricare le segnalazioni. Riprova tra poco.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <nav aria-label="Filtra per stato" className="flex flex-wrap gap-2">
              {tabs.map(t => (
                <Link
                  key={t.key} href={href(t.key)} aria-current={filter === t.key ? 'true' : undefined}
                  className={cn(buttonVariants('secondary'), filter === t.key && 'border-brand-dark text-brand-dark bg-brand-dark/6')}
                >
                  {t.label}<span className="ml-2 tabular-nums text-neutral-500">{listOf(t.key).length}</span>
                </Link>
              ))}
            </nav>
          </div>

          {residences.length > 1 && (
            <nav aria-label="Filtra per residenza" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] leading-normal">
              <span className="text-sm font-medium text-neutral-500">Residenza</span>
              {[['', 'Tutte'] as const, ...residences].map(([id, name]) => (
                <Link
                  key={id || 'tutte'} href={href(filter, id || undefined)} aria-current={(residenceId ?? '') === id ? 'true' : undefined}
                  className={cn('inline-flex items-center min-h-11 lg:min-h-0 rounded hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-dark/20',
                    (residenceId ?? '') === id ? 'font-medium text-brand-dark' : 'text-neutral-600')}
                >
                  {name}
                </Link>
              ))}
            </nav>
          )}

          {groups.length > 0 && (
            <section aria-label="Pratiche aperte">
              <h2 className="text-xl font-semibold tracking-tight text-brand-dark mb-3">Pratiche aperte</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {groups.map(g => (
                  <Link key={g.id} href={`/admin/segnalazioni/pratiche/${g.id}`} className="flex items-center gap-3 bg-surface rounded-xl border border-border p-4 hover:bg-background transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-dark/20">
                    <FolderKanban className="w-4 h-4 text-text-secondary flex-shrink-0" strokeWidth={1.6} aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-[15px] leading-normal font-medium text-text-primary break-words">{g.title}</span>
                      <span className="block text-sm text-text-secondary mt-0.5">{pluralize(g.open, 'segnalazione aperta', 'segnalazioni aperte')}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {sections.length > 0 ? sections.map(x => (
            <section key={x.title}>
              <h2 className="text-xl font-semibold tracking-tight text-brand-dark mb-3">{x.title} <span className="ml-1 font-normal text-neutral-600">{x.rows.length}</span></h2>
              <TicketTable rows={x.rows.map(t => toTableRow(t, now))} label={x.title} reminders={filter === 'aperte'} />
            </section>
          )) : (
            <div className="bg-surface rounded-xl border border-border px-6 py-12 text-center">
              <p className="text-[15px] leading-normal font-medium text-neutral-900">{all.length === 0 ? 'Ancora nessuna segnalazione' : 'Niente qui'}</p>
              <p className="text-[15px] leading-normal text-neutral-500 mt-1">
                {all.length === 0
                  ? 'Quando un residente segnala un problema lo trovi qui. Se ti chiamano al telefono, registra tu la richiesta.'
                  : filter === 'aperte' ? 'Nessuna segnalazione aperta.' : 'Nessuna segnalazione in questo gruppo.'}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
