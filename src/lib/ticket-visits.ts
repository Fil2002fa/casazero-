/**
 * La visita di una segnalazione (063_ticket_visits.sql, 064_ticket_questions.sql): fasce, situazione,
 * date scritte per esteso. Funzioni pure, uguali su server e browser: nessun
 * toLocaleDateString. `now` è sempre nowIT(), ora italiana.
 */
export type Slot = { data: string; dalle: string; alle: string }
export type VisitState = 'proposta' | 'alternativa' | 'confermata' | 'da_riprogrammare'
/** Come la 063, più le due situazioni che dipendono dall'ora: nessuno deve scriverle. */
export type Visit = VisitState | 'nessuna' | 'proposta_scaduta' | 'da_verificare'

const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato']
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/

/** Adesso in Italia: '2027-01-15T09:30'. */
export function nowIT(date: Date = new Date()): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

/** '2027-01-15' → 'venerdì 15 gennaio'. */
export function dayLongIT(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  if (!m) return ''
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return `${GIORNI[d.getUTCDay()]} ${d.getUTCDate()} ${MESI[d.getUTCMonth()]}`
}

/** '2027-02-05' → '5 febbraio 2027'. */
export function dateLongIT(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m && MESI[Number(m[2]) - 1] ? `${Number(m[3])} ${MESI[Number(m[2]) - 1]} ${m[1]}` : ''
}

const hour = (h: string) => h.replace(/^0/, '').replace(/:00$/, '')

/** 'dalle 9 alle 11'. È quando arriva, non la durata dei lavori. */
export function arrivalLabel(s: Slot): string {
  return s.alle ? `dalle ${hour(s.dalle)} alle ${hour(s.alle)}` : `alle ${hour(s.dalle)}`
}
export function slotLabel(s: Slot): string {
  return `${dayLongIT(s.data)}, ${arrivalLabel(s)}`
}
export function sameSlot(a: Slot, b: Slot): boolean {
  return a.data === b.data && a.dalle === b.dalle && a.alle === b.alle
}

/** Giorno vero, fine dopo l'inizio, inizio non prima di `from` (giorno oppure giorno e ora), entro due anni. */
export function isValidSlot(v: unknown, from: string): v is Slot {
  if (typeof v !== 'object' || v === null) return false
  const { data, dalle, alle } = v as Record<string, unknown>
  if (typeof data !== 'string' || typeof dalle !== 'string' || typeof alle !== 'string') return false
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !HOUR.test(dalle) || !HOUR.test(alle) || alle <= dalle) return false
  const d = new Date(`${data}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== data) return false
  return `${data}T${dalle}` >= from && Number(data.slice(0, 4)) <= Number(from.slice(0, 4)) + 2
}

export function visitOf(
  t: { visit_state: VisitState | null; visit_reply_by: string | null; appointment_date: string | null; appointment_time: string | null },
  now: string,
): Visit {
  if (t.visit_state === null) return 'nessuna'
  if (t.visit_state === 'proposta') return (t.visit_reply_by ?? '') < now.slice(0, 10) ? 'proposta_scaduta' : 'proposta'
  if (t.visit_state === 'confermata') return `${t.appointment_date}T${t.appointment_time}` <= now ? 'da_verificare' : 'confermata'
  return t.visit_state
}

/** "Il tecnico non è arrivato": solo a fascia finita. */
export function slotIsOver(t: { appointment_date: string | null; appointment_time: string | null; appointment_end: string | null }, now: string): boolean {
  return t.appointment_date !== null && `${t.appointment_date}T${t.appointment_end ?? t.appointment_time}` <= now
}

export type ResidentVisitAction = 'orario_scelto' | 'orario_alternativo' | 'visita_saltata'

/** Cosa può fare il residente in ogni situazione. La stessa regola è in czero_ticket_act. */
export function canResidentDo(action: ResidentVisitAction, visit: Visit, access: boolean, over: boolean): boolean {
  switch (action) {
    case 'orario_scelto': return visit === 'proposta'
    case 'visita_saltata': return visit === 'da_verificare' && access && over
    case 'orario_alternativo':
      return visit === 'proposta' || visit === 'proposta_scaduta' || visit === 'alternativa' || (visit === 'confermata' && access)
  }
}

/** Sposta un'ora di mezz'ora alla volta, tra le 6 e le 22. Vuota: parte da `start`. */
export function stepHour(h: string, by: 30 | -30, start = '09:00'): string {
  const m = /^(\d{2}):(\d{2})$/.exec(h)
  if (!m) return start
  const t = Math.min(22 * 60, Math.max(6 * 60, Number(m[1]) * 60 + Number(m[2]) + by))
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

/** Ora scritta a mano: '9', '930', '18.30', '18:30' → 'HH:MM'. Altrimenti null. */
export function readHour(text: string): string | null {
  const m = /^(\d{1,2})(?:[:., ]?(\d{2}))?$/.exec(text.trim())
  if (!m) return null
  const h = `${m[1].padStart(2, '0')}:${m[2] ?? '00'}`
  return HOUR.test(h) ? h : null
}

export function addDaysTo(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return ''
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
