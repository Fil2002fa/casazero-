/**
 * Membership attiva e sottotitolo della barra in alto del residente, col client
 * di sessione (RLS). `error` non viene scartato: un fallimento tecnico è un esito
 * distinto da "nessuna unità associata" (bug class in CLAUDE.md).
 */
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { formatUnitLabel } from '@/lib/formatUnitLabel'
import { topBarSubtitle, type TopBarSubtitleInput } from '@/lib/resident-top-bar'

/** Membership attiva del residente, una sola lettura per richiesta. Se sono più di una vale la più recente. */
export const getActiveMembership = cache(async (profileId: string) => {
  const supabase = await createClient()
  return supabase
    .from('unit_members')
    .select('unit_id, units(id, label, delivery_date, residence_id, residences(name, photo_url, address))')
    .eq('profile_id', profileId)
    .is('ended_at', null)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle()
})

export const getResidentTopBarSubtitle = cache(async (profileId: string): Promise<string> => {
  const { data, error } = await getActiveMembership(profileId)

  if (error) {
    console.error('[resident-top-bar] lettura membership fallita', { profileId, code: error.code, message: error.message })
    return topBarSubtitle({ state: 'error' })
  }
  const unit = data?.units as unknown as { label: string; residences: { name: string } | null } | null
  if (!unit) return topBarSubtitle({ state: 'no-unit' })
  const input: TopBarSubtitleInput = {
    state: 'ok',
    residenceName: unit.residences?.name ?? null,
    unitLabel: formatUnitLabel(unit.label),
  }
  return topBarSubtitle(input)
})
