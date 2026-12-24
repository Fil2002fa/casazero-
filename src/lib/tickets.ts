/**
 * Regole delle segnalazioni (061_tickets.sql) come funzioni pure: stati, chi
 * può fare cosa, testi, controlli. Le usano pagine, moduli e server action, e
 * scripts/verify-tickets.mjs le prova senza avviare l'app.
 * Import relativi: vedi scripts/ts-resolve-hooks.mjs.
 */
import { formatDateIT } from './formatDate'

export type TicketStatus = 'nuova' | 'in_lavorazione' | 'risolta' | 'respinta'
export type TicketScope = 'appartamento' | 'parti_comuni'
export type TicketEventType =
  | 'creata' | 'presa_in_carico' | 'appuntamento_fissato' | 'risolta'
  | 'respinta' | 'confermata' | 'riaperta' | 'impianto_indicato'
  | 'incaricato' | 'prossima_azione' | 'passata' | 'collegata' | 'scollegata'
export type TicketHandler = 'impresa' | 'amministratore'
export type TicketSource = 'portale' | 'telefono' | 'rapporto'

export type TicketRow = {
  id: string
  residence_id: string
  /** Nullo solo per le osservazioni nate da un rapporto tecnico. */
  unit_id: string | null
  number: number
  scope: TicketScope
  place: string
  description: string
  status: TicketStatus
  handler: TicketHandler
  source: TicketSource
  group_id: string | null
  assignee_name: string | null
  next_action: string | null
  next_action_date: string | null
  sistema: string | null
  appointment_date: string | null
  appointment_time: string | null
  reply: string | null
  confirmed_at: string | null
  has_resident: boolean
  created_at: string
  updated_at: string
}

export const TICKET_SELECT =
  'id, residence_id, unit_id, number, scope, place, description, status, handler, source, group_id, assignee_name, next_action, next_action_date, sistema, appointment_date, appointment_time, reply, confirmed_at, has_resident, created_at, updated_at'

export const TICKET_BUCKET = 'ticket-photos'
export const TICKET_MAX_PHOTOS = 5
export const TICKET_MAX_PHOTO_BYTES = 3 * 1024 * 1024
export const TICKET_MAX_TEXT = 1000
/** Tetto di segnalazioni non chiuse per casa: freno agli invii ripetuti. */
export const TICKET_MAX_OPEN_PER_UNIT = 20

export const TICKET_PLACES: Record<TicketScope, readonly string[]> = {
  appartamento: ['Cucina', 'Soggiorno', 'Camera', 'Bagno', 'Corridoio', 'Terrazzo o giardino', 'Garage o cantina', 'Altro'],
  parti_comuni: ['Ingresso e scale', 'Ascensore', 'Garage comune', 'Cortile o giardino comune', 'Tetto o facciata', 'Locale tecnico', 'Altro'],
}

export const TICKET_SCOPE_LABELS: Record<TicketScope, string> = {
  appartamento: 'Il tuo appartamento',
  parti_comuni: 'Parti comuni',
}

export function isTicketScope(v: unknown): v is TicketScope {
  return v === 'appartamento' || v === 'parti_comuni'
}

export type TicketDraft = { scope: TicketScope; place: string; description: string }

/** Testo pulito: forma NFC, niente caratteri di controllo tranne l'a capo. */
export function cleanTicketText(v: unknown): string {
  if (typeof v !== 'string') return ''
  const cleaned = v
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n]|\p{Cf}/gu, ' ')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return Array.from(cleaned).slice(0, TICKET_MAX_TEXT).join('').trim()
}

export function parseTicketDraft(input: { scope: unknown; place: unknown; description: unknown }):
  | { ok: true; draft: TicketDraft }
  | { ok: false; error: string } {
  if (!isTicketScope(input.scope)) return { ok: false, error: 'Scegli se il problema è in casa tua o nelle parti comuni.' }
  if (typeof input.place !== 'string' || !TICKET_PLACES[input.scope].includes(input.place)) {
    return { ok: false, error: 'Scegli dove si trova il problema.' }
  }
  const description = cleanTicketText(input.description)
  if (description.length < 5) return { ok: false, error: 'Scrivi cosa succede, anche in poche parole.' }
  return { ok: true, draft: { scope: input.scope, place: input.place, description } }
}

/**
 * Atti di chi segue la segnalazione (impresa o amministratore): da quali stati
 * si può, e dove portano. `to: null` = lo stato non cambia, tranne che una
 * segnalazione nuova su cui qualcuno agisce diventa in lavorazione.
 */
export const STAFF_ACTIONS = {
  presa_in_carico:      { from: ['nuova'], to: 'in_lavorazione' },
  incaricato:           { from: ['nuova', 'in_lavorazione'], to: 'in_lavorazione' },
  prossima_azione:      { from: ['nuova', 'in_lavorazione'], to: 'in_lavorazione' },
  appuntamento_fissato: { from: ['nuova', 'in_lavorazione'], to: 'in_lavorazione' },
  risolta:              { from: ['in_lavorazione'], to: 'risolta' },
  respinta:             { from: ['nuova', 'in_lavorazione'], to: 'respinta' },
} as const satisfies Record<string, { from: readonly TicketStatus[]; to: TicketStatus }>

export type StaffAction = keyof typeof STAFF_ACTIONS

export function isStaffAction(v: unknown): v is StaffAction {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(STAFF_ACTIONS, v)
}

export function canStaffDo(action: StaffAction, status: TicketStatus): boolean {
  return (STAFF_ACTIONS[action].from as readonly TicketStatus[]).includes(status)
}

export function handlerForRole(role: string): TicketHandler | null {
  return role === 'super_admin' ? 'impresa' : role === 'admin' ? 'amministratore' : null
}

/** Uno solo la segue. L'altro la vede, ma agisce solo dopo che gli è stata passata. */
export function canHandle(t: Pick<TicketRow, 'handler'>, role: string): boolean {
  return handlerForRole(role) === t.handler
}

export const HANDLER_LABELS: Record<TicketHandler, string> = {
  impresa: 'Impresa',
  amministratore: 'Amministratore',
}

export type StaffInput = { text?: unknown; date?: unknown; time?: unknown }

/**
 * Controlla i dati di un atto e prepara il payload per czero_ticket_act.
 * Una sola fonte per dettaglio, pratica e server.
 */
export function parseStaffAction(action: StaffAction, input: StaffInput, today: string):
  | { ok: true; data: Record<string, string> }
  | { ok: false; error: string } {
  const text = cleanTicketText(input.text)
  const one = text.replace(/\s+/g, ' ')
  switch (action) {
    case 'presa_in_carico':
      return { ok: true, data: {} }
    case 'incaricato':
      if (one.length < 2 || one.length > 80) return { ok: false, error: 'Scrivi chi interviene, per esempio il nome della ditta.' }
      return { ok: true, data: { incaricato: one } }
    case 'prossima_azione':
      if (one.length < 3 || one.length > 120) return { ok: false, error: 'Scrivi la prossima azione in una frase breve.' }
      if (!isValidDay(input.date, today)) return { ok: false, error: 'Scegli una data da oggi in poi.' }
      return { ok: true, data: { azione: one, data: input.date } }
    case 'appuntamento_fissato':
      if (!isValidAppointment(input.date, input.time, today)) return { ok: false, error: 'Scegli una data da oggi in poi e un orario.' }
      return { ok: true, data: { data: input.date as string, ora: input.time as string, ...(text ? { testo: text } : {}) } }
    case 'risolta':
      if (text.length < 5) return { ok: false, error: 'Scrivi in breve cosa è stato fatto.' }
      return { ok: true, data: { testo: text } }
    case 'respinta':
      if (text.length < 10) return { ok: false, error: 'Spiega il motivo: il residente lo leggerà.' }
      return { ok: true, data: { testo: text } }
  }
}

/** Il residente risponde una volta sola, e solo quando l'impresa dice "risolta". */
export function awaitsConfirmation(t: Pick<TicketRow, 'status' | 'confirmed_at' | 'has_resident'>): boolean {
  return t.status === 'risolta' && t.confirmed_at === null && t.has_resident
}

export function isOpenTicket(status: TicketStatus): boolean {
  return status === 'nuova' || status === 'in_lavorazione'
}

/** Giorno vero del calendario, da oggi a due anni. */
export function isValidDay(date: unknown, today: string): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const d = new Date(`${date}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date &&
    date >= today && Number(date.slice(0, 4)) <= Number(today.slice(0, 4)) + 2
}

export function isValidAppointment(date: unknown, time: unknown, today: string): boolean {
  return isValidDay(date, today) && typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
}

export type TicketTone = 'new' | 'work' | 'ask' | 'done' | 'off'

/** Stato mostrato. Dice cosa si aspetta, non solo a che punto è. */
export function ticketStatusView(
  t: Pick<TicketRow, 'status' | 'confirmed_at' | 'appointment_date' | 'has_resident'>,
  who: 'residente' | 'impresa',
): { label: string; tone: TicketTone } {
  switch (t.status) {
    case 'nuova':
      return { label: who === 'residente' ? 'Inviata' : 'Nuova', tone: 'new' }
    case 'in_lavorazione':
      return { label: t.appointment_date ? 'Appuntamento fissato' : 'In lavorazione', tone: 'work' }
    case 'risolta':
      if (t.confirmed_at) return { label: 'Risolta e confermata', tone: 'done' }
      if (!t.has_resident) return { label: 'Risolta', tone: 'done' }
      return who === 'residente'
        ? { label: 'Serve la tua conferma', tone: 'ask' }
        : { label: 'Risolta, senza conferma', tone: 'done' }
    case 'respinta':
      return { label: 'Non accolta', tone: 'off' }
  }
}

export function appointmentLabel(t: Pick<TicketRow, 'appointment_date' | 'appointment_time'>): string | null {
  if (!t.appointment_date) return null
  return `${formatDateIT(t.appointment_date)}${t.appointment_time ? ` alle ${t.appointment_time}` : ''}`
}

export function ticketTitle(t: Pick<TicketRow, 'scope' | 'place'>): string {
  if (t.place !== 'Altro') return t.place
  return t.scope === 'parti_comuni' ? 'Parti comuni' : 'Appartamento'
}

/** Giorno italiano di un istante, 'YYYY-MM-DD'. */
export function dayIT(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
}

/** Giorni feriali (lun-ven) passati dopo `from`, fino a `today` compreso. Le festività non sono considerate. */
export function workingDaysSince(from: string, today: string): number {
  let n = 0
  const d = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${today}T00:00:00Z`).getTime()
  for (d.setUTCDate(d.getUTCDate() + 1); d.getTime() <= end && n < 999; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) n++
  }
  return n
}

/** Obiettivo di prima risposta, in giorni feriali. */
export const FIRST_REPLY_DAYS = 2

/** Cosa si aspetta e per quando: la data più vicina tra appuntamento e prossima azione. */
export function nextStep(t: Pick<TicketRow, 'status' | 'appointment_date' | 'appointment_time' | 'next_action' | 'next_action_date'>):
  { text: string; date: string } | null {
  if (!isOpenTicket(t.status)) return null
  const steps: { text: string; date: string }[] = []
  if (t.appointment_date) steps.push({ text: `Appuntamento${t.appointment_time ? ` alle ${t.appointment_time}` : ''}`, date: t.appointment_date })
  if (t.next_action && t.next_action_date) steps.push({ text: t.next_action, date: t.next_action_date })
  steps.sort((a, b) => a.date.localeCompare(b.date))
  return steps[0] ?? null
}

export type QueueKey = 'da_prendere' | 'in_ritardo' | 'senza_azione' | 'in_corso' | 'da_confermare' | 'chiuse'

export const QUEUE_LABELS: Record<QueueKey, string> = {
  da_prendere: 'Da prendere in carico',
  in_ritardo: 'In ritardo',
  senza_azione: 'Senza prossima azione',
  in_corso: 'In corso',
  da_confermare: 'Da confermare',
  chiuse: 'Chiuse',
}

type QueueRow = Pick<TicketRow, 'status' | 'confirmed_at' | 'has_resident' | 'created_at' | 'updated_at' | 'appointment_date' | 'appointment_time' | 'next_action' | 'next_action_date'>

/** Ogni segnalazione sta in un gruppo solo: contatori ed elenco vengono da qui. */
export function queueKey(t: QueueRow, today: string): QueueKey {
  if (t.status === 'nuova') return workingDaysSince(dayIT(t.created_at), today) > FIRST_REPLY_DAYS ? 'in_ritardo' : 'da_prendere'
  if (t.status === 'in_lavorazione') {
    const step = nextStep(t)
    if (!step) return 'senza_azione'
    return step.date < today ? 'in_ritardo' : 'in_corso'
  }
  return awaitsConfirmation(t) ? 'da_confermare' : 'chiuse'
}

/** Aspettano una mossa di chi le segue: è il numero accanto alla voce di menu. */
export function needsStaff(key: QueueKey): boolean {
  return key === 'in_ritardo' || key === 'da_prendere' || key === 'senza_azione'
}

/** Perché è in ritardo, in parole. */
export function lateReason(t: QueueRow, today: string): string | null {
  if (queueKey(t, today) !== 'in_ritardo') return null
  const step = nextStep(t)
  if (step) return `${step.text} previsto il ${formatDateIT(step.date)}`
  return `Senza risposta da ${workingDaysSince(dayIT(t.created_at), today)} giorni lavorativi`
}

const QUEUE_ORDER: QueueKey[] = ['in_ritardo', 'da_prendere', 'senza_azione', 'in_corso', 'da_confermare', 'chiuse']

/** Prima chi aspetta da più tempo; le chiuse dalla più recente. */
export function sortQueue<T extends QueueRow>(rows: readonly T[], today: string): T[] {
  return [...rows].sort((a, b) => {
    const ka = queueKey(a, today)
    const kb = queueKey(b, today)
    if (ka !== kb) return QUEUE_ORDER.indexOf(ka) - QUEUE_ORDER.indexOf(kb)
    if (ka === 'chiuse') return b.updated_at.localeCompare(a.updated_at)
    if (ka === 'in_corso') return (nextStep(a)?.date ?? '').localeCompare(nextStep(b)?.date ?? '')
    return a.created_at.localeCompare(b.created_at)
  })
}

export type TicketEventRow = {
  id: string
  event_type: TicketEventType
  actor_name: string | null
  payload: { testo?: string; data?: string; ora?: string; sistema?: string; foto?: number; origine?: string; incaricato?: string; azione?: string; handler?: string }
  created_at: string
}

const EVENT_LABELS: Record<TicketEventType, string> = {
  creata: 'Segnalazione inviata',
  presa_in_carico: 'Presa in carico',
  appuntamento_fissato: 'Appuntamento fissato',
  risolta: 'Segnata come risolta',
  respinta: 'Non accolta',
  confermata: 'Confermato: è tutto a posto',
  riaperta: 'Riaperta: il problema c’è ancora',
  impianto_indicato: 'Impianto indicato',
  incaricato: 'Incaricato',
  prossima_azione: 'Prossima azione',
  passata: 'Cambio di chi la segue',
  collegata: 'Collegata a una pratica',
  scollegata: 'Tolta dalla pratica',
}

export function ticketEventView(e: TicketEventRow): { title: string; detail: string | null } {
  const title = EVENT_LABELS[e.event_type] ?? 'Aggiornamento'
  if (e.event_type === 'appuntamento_fissato') {
    return { title, detail: appointmentLabel({ appointment_date: e.payload.data ?? null, appointment_time: e.payload.ora ?? null }) }
  }
  if (e.event_type === 'creata' && e.payload.origine === 'telefono') return { title: 'Registrata da una richiesta a voce', detail: null }
  if (e.event_type === 'creata' && e.payload.origine === 'rapporto') return { title: 'Nata da un rapporto tecnico', detail: null }
  if (e.event_type === 'incaricato') return { title, detail: e.payload.incaricato ?? null }
  if (e.event_type === 'prossima_azione') {
    return { title, detail: [e.payload.azione, e.payload.data ? `entro il ${formatDateIT(e.payload.data)}` : null].filter(Boolean).join(', ') || null }
  }
  if (e.event_type === 'passata') {
    return { title, detail: e.payload.handler === 'impresa' || e.payload.handler === 'amministratore' ? `Ora la segue: ${HANDLER_LABELS[e.payload.handler].toLowerCase()}` : null }
  }
  return { title, detail: e.payload.testo ?? null }
}

/** Eventi di lavoro interno: il residente non sa che la sua fa parte di una pratica con altre. */
const INTERNAL_EVENTS: readonly TicketEventType[] = ['collegata', 'scollegata', 'impianto_indicato']
export function residentEvents<T extends Pick<TicketEventRow, 'event_type'>>(events: readonly T[]): T[] {
  return events.filter(e => !INTERNAL_EVENTS.includes(e.event_type))
}

/** Data e ora di un istante nel fuso italiano, uguali su server e browser: "24 dic 2026, 20:22". */
export function formatInstantIT(iso: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date(iso)).map(p => [p.type, p.value]),
  )
  return `${formatDateIT(`${parts.year}-${parts.month}-${parts.day}`)}, ${parts.hour}:${parts.minute}`
}
