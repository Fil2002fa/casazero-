import type { Metadata } from 'next'
import { requireProfile } from '@/lib/auth'
import { MaintenanceDetail } from '../MaintenanceDetail'
import { firstInPlan } from '../plan'
import { loadResidentPlan } from '../plan.server'

export const metadata: Metadata = { title: 'Manutenzioni' }

/** L'elenco è nel layout. Qui, da computer, il dettaglio della prima voce. */
export default async function ManutenzioniPage() {
  const profile = await requireProfile()
  const plan = await loadResidentPlan(profile.id)
  const first = plan.state === 'ok' ? firstInPlan(plan.items, plan.today) : null
  return first ? <MaintenanceDetail id={first.id} /> : null
}
