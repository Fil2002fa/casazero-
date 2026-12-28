import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth'
import { PageHeader } from '@/components/PageHeader'
import { compareUnitLabels } from '@/lib/unit-utils'
import { unitLabelWithPrefix } from '@/lib/formatUnitLabel'
import { RegisterForm } from './RegisterForm'

export const metadata: Metadata = { title: 'Nuova segnalazione' }

export default async function RegistraRichiestaPage({ searchParams }: { searchParams: Promise<{ unita?: string }> }) {
  const { unita } = await searchParams
  const profile = await requireRole(['admin', 'super_admin'])
  const isBuilder = profile.role === 'super_admin'
  const supabase = await createClient()
  const { data, error } = await supabase.from('residences').select('id, name, units(id, label)').order('name')
  if (error) console.error('[registra richiesta] lettura residenze fallita', { profileId: profile.id, error })
  const residences = ((data ?? []) as { id: string; name: string; units: { id: string; label: string }[] }[]).map(r => ({
    id: r.id, name: r.name,
    units: [...(r.units ?? [])].sort((a, b) => compareUnitLabels(a.label, b.label)).map(u => ({ id: u.id, label: unitLabelWithPrefix(u.label) })),
  })).filter(r => r.units.length > 0)

  return (
    <div className="space-y-6 max-w-2xl">
      <PageHeader
        back={{ href: '/admin/segnalazioni', label: isBuilder ? 'Post-vendita' : 'Parti comuni' }}
        title="Nuova segnalazione"
        description="Ti hanno chiamato o scritto? Mettila qui, così non si perde. Il residente la trova nel portale."
      />
      {error || residences.length === 0
        ? <p role="alert" className="bg-surface rounded-xl border border-border p-6 text-[15px] leading-normal">{error ? 'Non è stato possibile caricare le residenze. Riprova tra poco.' : 'Non ci sono ancora unità su cui registrare una richiesta.'}</p>
        : <RegisterForm residences={residences} commonOnly={!isBuilder} initialUnit={unita} />}
    </div>
  )
}
