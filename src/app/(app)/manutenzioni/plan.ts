import type { CompletionMode, MaintenanceStatus, ObligationType } from '@/types/database'
import { AWAITING_DELIVERY_LABEL } from '@/lib/maintenance-status'

export type ListItem = {
  id: string
  title: string
  category: string
  obligationType: ObligationType | null
  frequencyMonths: number | null
  status: MaintenanceStatus
  isAwaitingDelivery: boolean
  mode: CompletionMode | null
  unitId: string | null
  residenceId: string
  lastCompletedAt: string | null
  historyUnavailable: boolean
  nextDueDate: string | null
}

export type Bucket = 'overdue' | 'soon' | 'future' | 'progress' | 'delivery' | 'reminder'
export const GROUPS: { key: Bucket; label: string }[] = [
  { key: 'overdue', label: 'Scadute' },
  { key: 'soon', label: 'Entro 30 giorni' },
  { key: 'progress', label: 'In corso' },
  { key: 'future', label: 'Più avanti' },
  { key: 'delivery', label: AWAITING_DELIVERY_LABEL },
  { key: 'reminder', label: 'Consigli per la casa' },
]
export const FILTERS = [
  { key: 'all', label: 'Tutte' },
  { key: 'attention', label: 'Da fare' },
  { key: 'common', label: 'Parti comuni' },
] as const

export const RESIDENT_MODE_LABELS: Record<CompletionMode, string> = {
  residente: 'Tocca a te',
  amministratore: 'Se ne occupa l’amministratore',
  promemoria: 'Solo promemoria',
}

// Un'unica classificazione alimenta riepilogo, filtri e gruppi.
export function listBucket(item: ListItem, today: string, horizon: string): Bucket {
  if (item.mode === 'promemoria') return 'reminder'
  if (item.status === 'in_corso') return 'progress'
  if (item.isAwaitingDelivery || !item.nextDueDate) return 'delivery'
  if (item.status === 'scaduta') return 'overdue'
  if (item.nextDueDate >= today && item.nextDueDate <= horizon) return 'soon'
  return 'future'
}

/** Oggi più trenta giorni: la finestra di "Entro 30 giorni". */
export function planHorizon(today: string): string {
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 30)
  return d.toISOString().slice(0, 10)
}

/** Le voci nell'ordine in cui si leggono: prima l'appartamento, poi le parti comuni; dentro, per urgenza. */
export function inPlanOrder<T extends { item: ListItem; bucket: Bucket }>(rows: readonly T[]): T[] {
  return [false, true].flatMap(common => GROUPS.flatMap(g => rows.filter(r => (r.item.unitId === null) === common && r.bucket === g.key)))
}

/** La voce aperta quando non se n'è scelta una. */
export function firstInPlan(items: readonly ListItem[], today: string): ListItem | null {
  const horizon = planHorizon(today)
  return inPlanOrder(items.map(item => ({ item, bucket: listBucket(item, today, horizon) })))[0]?.item ?? null
}
