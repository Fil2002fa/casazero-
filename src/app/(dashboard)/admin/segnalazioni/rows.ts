import { unitLabelWithPrefix } from '@/lib/formatUnitLabel'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { QUEUE_LABELS, needsStaff, reminderView, staffView, ticketHeadline, ticketStatusView, TICKET_SELECT, type TicketReminder, type TicketRow } from '@/lib/tickets'
import type { TicketTableRow } from './TicketTable'

export const TICKET_LIST_SELECT = `${TICKET_SELECT}, units(label), residences(name), ticket_reminders(text, due_date)`

export type TicketListRow = TicketRow & { unitLabel: string; residenceName: string; reminder: TicketReminder | null; residentName: string | null }

export function toListRow(raw: Record<string, unknown>, names: Record<string, string> = {}): TicketListRow {
  const { units, residences, ticket_reminders, ...rest } = raw
  return {
    ...(rest as unknown as TicketRow),
    unitLabel: normalizeEmbed<{ label: string }>(units)?.label ?? '—',
    residenceName: normalizeEmbed<{ name: string }>(residences)?.name ?? '—',
    residentName: names[raw.id as string] ?? null,
    reminder: normalizeEmbed<TicketReminder>(ticket_reminders),
  }
}

/** "Unità 3, Anna Zanon" oppure "Parti comuni, Anna Zanon". */
export function homeOf(t: TicketListRow): string {
  return [t.scope === 'parti_comuni' ? 'Parti comuni' : unitLabelWithPrefix(t.unitLabel), t.residentName].filter(Boolean).join(', ')
}

export function toTableRow(t: TicketListRow, now: string): TicketTableRow {
  const view = staffView(t, now)
  return {
    id: t.id, title: ticketHeadline(t), residence: t.residenceName, home: homeOf(t),
    reminder: t.reminder && view.queue !== 'chiuse' ? reminderView(t.reminder, now) : null,
    state: view.queue === 'chiuse' ? ticketStatusView(t, 'impresa', now).label : view.text ?? QUEUE_LABELS[view.queue],
    tone: view.queue === 'in_ritardo' ? 'late' : needsStaff(view.queue) ? 'todo' : 'calm',
  }
}
