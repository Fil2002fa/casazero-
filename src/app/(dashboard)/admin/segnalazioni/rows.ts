import { formatDateIT } from '@/lib/formatDate'
import { unitLabelWithPrefix } from '@/lib/formatUnitLabel'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { HANDLER_LABELS, lateReason, nextStep, queueKey, ticketTitle, TICKET_SELECT, type TicketRow } from '@/lib/tickets'
import type { TicketTableRow } from './TicketTable'

export const TICKET_LIST_SELECT = `${TICKET_SELECT}, units(label), residences(name)`

export type TicketListRow = TicketRow & { unitLabel: string; residenceName: string }

export function toListRow(raw: Record<string, unknown>): TicketListRow {
  const { units, residences, ...rest } = raw
  return {
    ...(rest as unknown as TicketRow),
    unitLabel: normalizeEmbed<{ label: string }>(units)?.label ?? '—',
    residenceName: normalizeEmbed<{ name: string }>(residences)?.name ?? '—',
  }
}

/** "Residenza Magnolia · Parti comuni" oppure "Residenza Magnolia · Unità 3". */
export function whereOf(t: TicketListRow): string {
  return `${t.residenceName} · ${t.scope === 'parti_comuni' ? 'Parti comuni' : unitLabelWithPrefix(t.unitLabel)}`
}

export function toTableRow(t: TicketListRow, today: string): TicketTableRow {
  const step = nextStep(t)
  const late = lateReason(t, today)
  return {
    id: t.id, number: t.number, title: ticketTitle(t), where: whereOf(t), description: t.description,
    queue: queueKey(t, today),
    ticket: { status: t.status, confirmed_at: t.confirmed_at, appointment_date: t.appointment_date, has_resident: t.has_resident },
    who: t.assignee_name ?? `Da scegliere (${HANDLER_LABELS[t.handler].toLowerCase()})`,
    next: late ?? (step ? `${step.text}, ${formatDateIT(step.date)}` : null),
    nextLate: late !== null,
  }
}
