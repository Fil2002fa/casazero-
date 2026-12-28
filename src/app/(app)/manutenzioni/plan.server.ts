import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { getActiveMembership } from '@/lib/resident-unit'
import {
  isCountable, isAwaitingDelivery, resolveCompletionMode, resolveFrequencyMonths,
  resolveObligationType, resolveLiveStatus, todayISO,
  type LiveStatusItem,
} from '@/lib/maintenance-status'
import type { ObligationType } from '@/types/database'
import type { ListItem } from './plan'

type ItemRow = LiveStatusItem & {
  id: string
  unit_id: string | null
  residence_id: string
  frequency_months: number | null
  obligation_type: ObligationType | null
  maintenance_templates: (LiveStatusItem['maintenance_templates'] & {
    title: string
    category: string
    scope: string
    frequency_months: number
    obligation_type: ObligationType | null
  }) | null
}

export type ResidentPlan =
  | { state: 'error' }
  | { state: 'no-unit' }
  | { state: 'ok'; items: ListItem[]; today: string; residenceName: string; unitLabel: string }

/**
 * Il piano di chi abita. Lo leggono il layout (elenco) e la pagina (prima voce, da
 * computer): in cache(), quindi una lettura sola per richiesta.
 */
export const loadResidentPlan = cache(async (profileId: string): Promise<ResidentPlan> => {
  const supabase = await createClient()

  // Prima la membership (già letta dal layout, in cache), poi le voci col perimetro esplicito.
  const { data: membership, error: membershipError } = await getActiveMembership(profileId)
  const scope = membership?.units as unknown as { residence_id: string } | null

  const { data: rawItems, error: itemsError } = membership && scope
    ? await supabase
      .from('maintenance_items')
      .select(`
        id, status, next_due_date, unit_id, residence_id, completion_mode, activation_status, frequency_months, obligation_type,
        maintenance_templates!inner(title, category, completion_mode, is_active, scope, frequency_months, obligation_type)
      `)
      .eq('residence_id', scope.residence_id)
      .or(`unit_id.eq.${membership.unit_id},unit_id.is.null`)
      .neq('status', 'completata')
      .eq('activation_status', 'inclusa')
      .order('next_due_date', { ascending: true, nullsFirst: false })
    : { data: [], error: null }

  if (membershipError || itemsError) {
    console.error('[manutenzioni] Errore caricamento lista', { membershipError, itemsError })
    return { state: 'error' }
  }
  if (!membership) return { state: 'no-unit' }

  const unit = membership.units as unknown as { residence_id: string; label: string; residences: { name: string } | null } | null

  // Solo voci a catalogo attivo e incluse nella residenza (isCountable) entrano
  // in un bucket: stesso invariante del Fascicolo/PDF, mai raw status/priority.
  const items = ((rawItems ?? []) as unknown as ItemRow[]).filter(isCountable)
  const today = todayISO()

  // Un solo round-trip, un solo completamento per voce: niente N+1 né
  // caricamento dell'intero fascicolo. Entrambe le relazioni rispettano RLS.
  const datedIds = items.filter(i => resolveCompletionMode(i) !== 'promemoria').map(i => i.id)
  const { data: history, error: historyError } = datedIds.length
    ? await supabase.from('maintenance_items')
      .select('id, completions(completed_at)')
      .in('id', datedIds)
      .order('completed_at', { referencedTable: 'completions', ascending: false })
      .limit(1, { referencedTable: 'completions' })
    : { data: [], error: null }
  if (historyError) console.error('[manutenzioni] Errore lettura ultime esecuzioni', historyError)
  const lastExecution = new Map((history ?? []).map(row => [row.id, row.completions[0]?.completed_at ?? null]))

  const toListItem = (i: ItemRow): ListItem => ({
    id: i.id,
    title: i.maintenance_templates?.title ?? '—',
    category: i.maintenance_templates?.category ?? '',
    obligationType: resolveObligationType(i),
    frequencyMonths: resolveFrequencyMonths(i),
    status: resolveLiveStatus(i, today),
    isAwaitingDelivery: isAwaitingDelivery(i),
    mode: resolveCompletionMode(i),
    unitId: i.unit_id,
    residenceId: i.residence_id,
    nextDueDate: resolveCompletionMode(i) === 'promemoria' ? null : i.next_due_date,
    lastCompletedAt: lastExecution.get(i.id) ?? null,
    historyUnavailable: Boolean(historyError) || (resolveCompletionMode(i) !== 'promemoria' && !lastExecution.has(i.id)),
  })

  return { state: 'ok', items: items.map(toListItem), today, residenceName: unit?.residences?.name ?? 'La tua residenza', unitLabel: unit?.label ?? '' }
})
