import { unitLabelWithPrefix } from '@/lib/formatUnitLabel'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { HANDLER_LABELS, staffView, ticketStatusView, ticketTitle, TICKET_SELECT, type TicketReminder, type TicketRow } from '@/lib/tickets'
import type { TicketTableRow } from './TicketTable'

export const TICKET_LIST_SELECT = `${TICKET_SELECT}, units(label), residences(name), ticket_reminders(text, due_date)`

export type TicketListRow = TicketRow & { unitLabel: string; residenceName: string; reminder: TicketReminder | null }

export function toListRow(raw: Record<string, unknown>): TicketListRow {
  const { units, residences, ticket_reminders, ...rest } = raw
  return {
    ...(rest as unknown as TicketRow),
    unitLabel: normalizeEmbed<{ label: string }>(units)?.label ?? '—',
    residenceName: normalizeEmbed<{ name: string }>(residences)?.name ?? '—',
    reminder: normalizeEmbed<TicketReminder>(ticket_reminders),
  }
}

/** "Residenza Magnolia · Parti comuni" oppure "Residenza Magnolia · Unità 3". */
export function whereOf(t: TicketListRow): string {
  return `${t.residenceName} · ${t.scope === 'parti_comuni' ? 'Parti comuni' : unitLabelWithPrefix(t.unitLabel)}`
}

export function toTableRow(t: TicketListRow, now: string): TicketTableRow {
  const view = staffView(t, now)
  return {
    id: t.id, number: t.number, title: ticketTitle(t), where: whereOf(t), description: t.description,
    queue: view.queue,
    closedLabel: view.queue === 'chiuse' ? ticketStatusView(t, 'impresa', now).label : null,
    who: t.assignee_name ?? `Da scegliere (${HANDLER_LABELS[t.handler].toLowerCase()})`,
    next: view.text,
    nextLate: view.queue === 'in_ritardo',
  }
}
