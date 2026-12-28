/**
 * Regole delle segnalazioni (061_tickets.sql, 063_ticket_visits.sql) come funzioni pure: stati, chi
 * può fare cosa, testi, controlli. Le usano pagine, moduli e server action, e
 * scripts/verify-tickets.mjs le prova senza avviare l'app.
 * Import relativi: vedi scripts/ts-resolve-hooks.mjs.
 */
import { formatDateIT } from './formatDate'
import { dayLongIT, isValidSlot, sameSlot, slotLabel, visitOf, type Slot, type VisitState } from './ticket-visits'

export type TicketStatus = 'nuova' | 'in_lavorazione' | 'risolta' | 'respinta'
export type TicketScope = 'appartamento' | 'parti_comuni'
export type TicketEventType =
  | 'creata' | 'presa_in_carico' | 'appuntamento_fissato' | 'risolta'
  | 'respinta' | 'confermata' | 'riaperta' | 'impianto_indicato'
  | 'incaricato' | 'prossima_azione' | 'passata' | 'collegata' | 'scollegata'
  | 'orari_proposti' | 'proposta_ritirata' | 'orario_scelto' | 'orario_alternativo' | 'richiamata_chiesta'
  | 'alternativa_accettata' | 'visita_annullata' | 'visita_saltata' | 'lavoro_parziale'
  | 'aggiornamento' | 'dettagli_aggiunti'
  | 'promemoria_impostato' | 'promemoria_modificato' | 'promemoria_completato' | 'promemoria_annullato'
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
  /** Aggiornamento promesso al residente. Il promemoria interno sta in ticket_reminders. */
  next_action: string | null
  next_action_date: string | null
  sistema: string | null
  appointment_date: string | null
  appointment_time: string | null
  appointment_end: string | null
  visit_state: VisitState | null
  visit_slots: Slot[] | null
  visit_reply_by: string | null
  visit_access: boolean
  reopened: boolean
  reply: string | null
  confirmed_at: string | null
  has_resident: boolean
  created_at: string
  updated_at: string
}

/** Promemoria di lavoro: arriva solo a chi segue la segnalazione (RLS 063). */
export type TicketReminder = { text: string; due_date: string }

export const TICKET_SELECT =
  'id, residence_id, unit_id, number, scope, place, description, status, handler, source, group_id, assignee_name, next_action, next_action_date, sistema, appointment_date, appointment_time, appointment_end, visit_state, visit_slots, visit_reply_by, visit_access, reopened, reply, confirmed_at, has_resident, created_at, updated_at'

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
  orari_proposti:       { from: ['in_lavorazione'], to: 'in_lavorazione' },
  proposta_ritirata:    { from: ['in_lavorazione'], to: 'in_lavorazione' },
  alternativa_accettata:{ from: ['in_lavorazione'], to: 'in_lavorazione' },
  visita_annullata:     { from: ['in_lavorazione'], to: 'in_lavorazione' },
  visita_saltata:       { from: ['in_lavorazione'], to: 'in_lavorazione' },
  lavoro_parziale:      { from: ['in_lavorazione'], to: 'in_lavorazione' },
  aggiornamento:        { from: ['in_lavorazione'], to: 'in_lavorazione' },
  promemoria_impostato: { from: ['in_lavorazione'], to: 'in_lavorazione' },
  promemoria_modificato:{ from: ['in_lavorazione'], to: 'in_lavorazione' },
  promemoria_completato:{ from: ['in_lavorazione'], to: 'in_lavorazione' },
  promemoria_annullato: { from: ['in_lavorazione'], to: 'in_lavorazione' },
  incaricato:           { from: ['nuova', 'in_lavorazione'], to: 'in_lavorazione' },
  prossima_azione:      { from: ['nuova', 'in_lavorazione'], to: 'in_lavorazione' },
  appuntamento_fissato: { from: ['nuova', 'in_lavorazione'], to: 'in_lavorazione' },
  risolta:              { from: ['in_lavorazione'], to: 'risolta' },
  respinta:             { from: ['nuova', 'in_lavorazione'], to: 'respinta' },
} as const satisfies Record<string, { from: readonly TicketStatus[]; to: TicketStatus }>

export type StaffAction = keyof typeof STAFF_ACTIONS

/** Sulla pratica solo ciò che ha senso uguale per tutti: orari e promemoria si gestiscono uno per uno. */
export const GROUP_ACTIONS: readonly StaffAction[] = ['presa_in_carico', 'prossima_azione', 'aggiornamento', 'incaricato', 'risolta', 'respinta']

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

export type StaffInput = { text?: unknown; date?: unknown; slots?: unknown; replyBy?: unknown; access?: unknown }

/**
 * Controlla i dati di un atto e prepara il payload per czero_ticket_act.
 * Una sola fonte per dettaglio, pratica e server. `now` = nowIT().
 */
export function parseStaffAction(action: StaffAction, input: StaffInput, now: string):
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string } {
  const today = now.slice(0, 10)
  const text = cleanTicketText(input.text)
  const one = text.replace(/\s+/g, ' ')
  const slots = Array.isArray(input.slots) ? input.slots : []
  const note = text ? { testo: text } : {}
  switch (action) {
    case 'presa_in_carico':
    case 'proposta_ritirata':
    case 'promemoria_completato':
    case 'promemoria_annullato':
      return { ok: true, data: note }
    case 'incaricato':
      if (one.length < 2 || one.length > 80) return { ok: false, error: 'Scrivi chi interviene, per esempio il nome della ditta.' }
      return { ok: true, data: { incaricato: one } }
    case 'prossima_azione':
      if (one.length < 3 || one.length > 120) return { ok: false, error: 'Scrivi in una frase breve su cosa lo aggiorni.' }
      if (!isValidDay(input.date, today)) return { ok: false, error: 'Scegli una data da oggi in poi.' }
      return { ok: true, data: { azione: one, data: input.date } }
    case 'promemoria_impostato':
    case 'promemoria_modificato':
      if (one.length < 3 || one.length > 120) return { ok: false, error: 'Scrivi cosa devi fare, in una frase breve.' }
      if (!isValidDay(input.date, today)) return { ok: false, error: 'Scegli una data da oggi in poi.' }
      return { ok: true, data: { testo: one, data: input.date } }
    case 'aggiornamento':
      if (text.length < 5) return { ok: false, error: 'Scrivi la novità per il residente.' }
      return { ok: true, data: { testo: text } }
    case 'orari_proposti': {
      if (slots.length < 1 || slots.length > 2 || !slots.every(s => isValidSlot(s, now))) {
        return { ok: false, error: 'Per ogni fascia scegli giorno, inizio e fine. La fine viene dopo l’inizio.' }
      }
      const clean = slots.map(s => ({ data: s.data, dalle: s.dalle, alle: s.alle })) as Slot[]
      if (clean.length === 2 && sameSlot(clean[0], clean[1])) return { ok: false, error: 'Le due fasce sono uguali.' }
      const first = clean.map(s => s.data).sort()[0]
      if (first <= today) return { ok: false, error: 'Proponi da domani in poi. Per oggi, chiama e registra l’accordo.' }
      if (!isValidDay(input.replyBy, today) || input.replyBy >= first) return { ok: false, error: 'La risposta serve prima del giorno della prima fascia.' }
      return { ok: true, data: { fasce: clean, rispondi_entro: input.replyBy, ...note } }
    }
    case 'appuntamento_fissato': {
      const s = slots[0]
      if (slots.length !== 1 || !isValidSlot(s, today)) return { ok: false, error: 'Scegli giorno, inizio e fine, da oggi in poi. La fine viene dopo l’inizio.' }
      return { ok: true, data: { fascia: { data: s.data, dalle: s.dalle, alle: s.alle }, presenza: input.access !== false, ...note } }
    }
    case 'alternativa_accettata': {
      const s = slots[0]
      if (slots.length !== 1 || !isValidSlot(s, now)) return { ok: false, error: 'Questo orario è già passato. Proponine un altro.' }
      return { ok: true, data: { fascia: { data: s.data, dalle: s.dalle, alle: s.alle } } }
    }
    case 'visita_annullata':
      if (text.length < 5) return { ok: false, error: 'Scrivi perché la visita è annullata: il residente lo leggerà.' }
      return { ok: true, data: { testo: text } }
    case 'visita_saltata':
      if (text.length < 5) return { ok: false, error: 'Scrivi perché la visita è saltata: il residente lo leggerà.' }
      return { ok: true, data: { testo: text } }
    case 'lavoro_parziale':
      if (text.length < 5) return { ok: false, error: 'Scrivi cosa è stato fatto e cosa manca.' }
      return { ok: true, data: { testo: text } }
    case 'risolta':
      if (text.length < 5) return { ok: false, error: 'Scrivi in breve cosa è stato fatto.' }
      return { ok: true, data: { testo: text } }
    case 'respinta':
      if (text.length < 10) return { ok: false, error: 'Spiega il motivo: il residente lo leggerà.' }
      return { ok: true, data: { testo: text } }
  }
}

/** Perché adesso non si può chiudere, o null. La stessa regola è in czero_ticket_act. */
export function closeBlock(t: VisitRow, now: string): string | null {
  const v = visitOf(t, now)
  if (v === 'proposta' || v === 'proposta_scaduta') return 'C’è una proposta di orario aperta. Se la visita non serve più, ritirala prima.'
  if (v === 'alternativa') return 'Il residente ha chiesto un altro orario. Rispondigli prima di chiudere.'
  if (v === 'confermata') return `La visita deve ancora avvenire. Potrai registrare com’è andata da ${dayLongIT(t.appointment_date)} alle ${t.appointment_time}. Se non serve più, annullala prima.`
  return null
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

export type TicketTone = 'new' | 'work' | 'ask' | 'done' | 'off'

type VisitRow = Pick<TicketRow, 'visit_state' | 'visit_reply_by' | 'appointment_date' | 'appointment_time' | 'appointment_end'>
export type TicketStateRow = VisitRow & Pick<TicketRow, 'status' | 'confirmed_at' | 'has_resident' | 'reopened'>

/** Stato mostrato. Dice cosa si aspetta, non solo a che punto è. */
export function ticketStatusView(t: TicketStateRow, who: 'residente' | 'impresa', now: string): { label: string; tone: TicketTone } {
  switch (t.status) {
    case 'nuova':
      return { label: who === 'residente' ? 'Inviata' : 'Nuova', tone: 'new' }
    case 'in_lavorazione':
      switch (visitOf(t, now)) {
        case 'proposta': return who === 'residente' ? { label: 'Scegli un orario', tone: 'ask' } : { label: 'Orario proposto', tone: 'work' }
        case 'alternativa': return { label: 'Orario da confermare', tone: 'work' }
        case 'confermata': return { label: 'Appuntamento confermato', tone: 'work' }
        case 'da_riprogrammare': return { label: 'Visita da riprogrammare', tone: 'work' }
        default: return { label: t.reopened ? 'Riaperta' : 'In lavorazione', tone: 'work' }
      }
    case 'risolta':
      if (t.confirmed_at) return { label: 'Risolta e confermata', tone: 'done' }
      if (!t.has_resident) return { label: 'Risolta', tone: 'done' }
      return who === 'residente'
        ? { label: 'Serve la tua conferma', tone: 'ask' }
        : { label: 'Risolta, senza conferma', tone: 'done' }
    case 'respinta':
      return { label: 'Chiusa senza intervento', tone: 'off' }
  }
}

export function ticketTitle(t: Pick<TicketRow, 'scope' | 'place'>): string {
  if (t.place !== 'Altro') return t.place
  return t.scope === 'parti_comuni' ? 'Parti comuni' : 'Appartamento'
}

/** Come la chiama chi l'ha scritta: la prima frase della descrizione, tagliata a parola intera. */
export function ticketHeadline(t: Pick<TicketRow, 'description'>): string {
  const first = t.description.trim().split(/\n|(?<=[.!?])\s/)[0].replace(/\s+/g, ' ').replace(/\.$/, '')
  if (first.length <= 70) return first
  const cut = first.slice(0, 69)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 40)).replace(/[\s,;:]+$/, '')}…`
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

/** Tocca al residente: scegliere un orario o dire se è risolto. */
export function residentTurn(t: TicketStateRow, now: string): boolean {
  return awaitsConfirmation(t) || (t.status === 'in_lavorazione' && visitOf(t, now) === 'proposta')
}

const whenOf = (t: VisitRow): Slot => ({ data: t.appointment_date ?? '', dalle: t.appointment_time ?? '', alle: t.appointment_end ?? '' })
export function appointmentText(t: VisitRow): string {
  return slotLabel(whenOf(t))
}

/** Una riga per gli elenchi del residente. La visita viene prima dell'aggiornamento promesso, mai la data più vicina. */
export function residentLine(t: TicketStateRow & Pick<TicketRow, 'next_action' | 'next_action_date'>, now: string): string {
  if (awaitsConfirmation(t)) return 'Il problema è risolto? Serve la tua risposta'
  if (t.status === 'nuova') return 'In attesa di una prima risposta'
  if (t.status !== 'in_lavorazione') return ticketStatusView(t, 'residente', now).label
  switch (visitOf(t, now)) {
    case 'proposta': return `Scegli un orario entro ${dayLongIT(t.visit_reply_by)}`
    case 'proposta_scaduta': return 'Gli orari proposti sono scaduti. Aspetta una nuova proposta'
    case 'alternativa': return 'Hai chiesto un altro orario. Aspetta la conferma'
    case 'richiamata': return 'Hai chiesto di essere richiamato'
    case 'confermata': return `Appuntamento ${appointmentText(t)}`
    case 'da_verificare': return 'Visita prevista. Aspetta l’esito'
    case 'da_riprogrammare': return 'Visita da riprogrammare'
    case 'nessuna':
      if (t.next_action && t.next_action_date) return t.next_action_date < now.slice(0, 10) ? 'Aggiornamento in ritardo' : `Aggiornamento entro ${dayLongIT(t.next_action_date)}`
      return t.reopened ? 'Riaperta. Ora tocca a chi la segue' : 'Presa in carico'
  }
}

/** Per la Home: la riga normale e, a parte, quello che si chiede al residente. */
export function residentLines(t: Parameters<typeof residentLine>[0], now: string): { main: string | null; ask: string | null } {
  const line = residentLine(t, now)
  return residentTurn(t, now) ? { main: null, ask: line } : { main: line, ask: null }
}

/** Va in "La tua casa, oggi": c'è una visita fissata, oppure tocca al residente. */
export function showsToday(t: TicketStateRow, now: string): boolean {
  return residentTurn(t, now) || (t.status === 'in_lavorazione' && ['confermata', 'da_verificare'].includes(visitOf(t, now)))
}

export type QueueKey = 'da_prendere' | 'in_ritardo' | 'da_fare' | 'in_corso' | 'da_confermare' | 'chiuse'

export const QUEUE_LABELS: Record<QueueKey, string> = {
  da_prendere: 'Da prendere in carico',
  in_ritardo: 'In ritardo',
  da_fare: 'Da fare',
  in_corso: 'In corso',
  da_confermare: 'Da verificare',
  chiuse: 'Chiuse',
}

export type QueueRow = TicketStateRow & Pick<TicketRow, 'created_at' | 'updated_at' | 'next_action' | 'next_action_date'> & { reminder?: TicketReminder | null }

/**
 * Gruppo e motivo, insieme: contatori, elenco e dettaglio vengono da qui.
 * `text` dice la prossima mossa a chi segue, `when` serve a ordinare.
 */
export function staffView(t: QueueRow, now: string): { queue: QueueKey; text: string | null; when: string | null } {
  const today = now.slice(0, 10)
  if (t.status === 'nuova') {
    const days = workingDaysSince(dayIT(t.created_at), today)
    return days > FIRST_REPLY_DAYS
      ? { queue: 'in_ritardo', text: `Senza risposta da ${days} giorni lavorativi`, when: null }
      : { queue: 'da_prendere', text: null, when: null }
  }
  if (t.status !== 'in_lavorazione') return { queue: awaitsConfirmation(t) ? 'da_confermare' : 'chiuse', text: null, when: null }

  const v = visitOf(t, now)
  const late = (text: string) => ({ queue: 'in_ritardo' as const, text, when: null })
  const todo = (text: string) => ({ queue: 'da_fare' as const, text, when: null })
  if (t.next_action_date && t.next_action_date < today) return late(`Aggiornamento promesso per il ${formatDateIT(t.next_action_date)}: ${t.next_action}`)
  if (v === 'da_verificare' && t.appointment_date && t.appointment_date < today) return late(`Registra com’è andata la visita del ${formatDateIT(t.appointment_date)}`)
  if (t.reminder && t.reminder.due_date < today) return late(`Promemoria del ${formatDateIT(t.reminder.due_date)}: ${t.reminder.text}`)

  if (t.reopened) return todo('Riaperta: il problema c’è ancora')
  switch (v) {
    case 'da_verificare': return todo('Registra com’è andata la visita')
    case 'alternativa': return todo('Il residente chiede un altro orario')
    case 'richiamata': return todo('Il residente chiede di essere richiamato')
    case 'proposta_scaduta': return todo('Il residente non ha risposto agli orari')
    case 'da_riprogrammare': return todo('Visita da riprogrammare')
  }
  if (t.reminder?.due_date === today) return todo(`Oggi: ${t.reminder.text}`)
  if (t.next_action_date === today) return todo(`Oggi hai promesso un aggiornamento: ${t.next_action}`)
  if (v === 'confermata') return { queue: 'in_corso', text: `Visita ${appointmentText(t)}`, when: t.appointment_date }
  if (v === 'proposta') return { queue: 'in_corso', text: `Il residente sceglie l’orario entro ${dayLongIT(t.visit_reply_by)}`, when: t.visit_reply_by }
  if (t.next_action && t.next_action_date) return { queue: 'in_corso', text: `Aggiornamento entro ${dayLongIT(t.next_action_date)}: ${t.next_action}`, when: t.next_action_date }
  if (t.reminder) return { queue: 'in_corso', text: `${t.reminder.text}, ${dayLongIT(t.reminder.due_date)}`, when: t.reminder.due_date }
  return todo('Decidi il prossimo passo')
}

export function queueKey(t: QueueRow, now: string): QueueKey {
  return staffView(t, now).queue
}

/** Aspettano una mossa di chi le segue: è il numero accanto alla voce di menu. */
export function needsStaff(key: QueueKey): boolean {
  return key === 'in_ritardo' || key === 'da_prendere' || key === 'da_fare'
}

const QUEUE_ORDER: QueueKey[] = ['in_ritardo', 'da_prendere', 'da_fare', 'in_corso', 'da_confermare', 'chiuse']

/** Prima chi aspetta da più tempo; le chiuse dalla più recente. */
export function sortQueue<T extends QueueRow>(rows: readonly T[], now: string): T[] {
  return [...rows].sort((a, b) => {
    const va = staffView(a, now)
    const vb = staffView(b, now)
    if (va.queue !== vb.queue) return QUEUE_ORDER.indexOf(va.queue) - QUEUE_ORDER.indexOf(vb.queue)
    if (va.queue === 'chiuse') return b.updated_at.localeCompare(a.updated_at)
    if (va.queue === 'in_corso') return (va.when ?? '').localeCompare(vb.when ?? '')
    return a.created_at.localeCompare(b.created_at)
  })
}

export type TicketEventRow = {
  id: string
  event_type: TicketEventType
  actor_name: string | null
  payload: { testo?: string; data?: string; fascia?: Slot; fasce?: Slot[]; rispondi_entro?: string; sistema?: string; foto?: number; origine?: string; incaricato?: string; azione?: string; handler?: string }
  created_at: string
}

const EVENT_LABELS: Record<TicketEventType, string> = {
  creata: 'Segnalazione inviata',
  presa_in_carico: 'Presa in carico',
  appuntamento_fissato: 'Appuntamento registrato',
  risolta: 'Segnata come risolta',
  respinta: 'Chiusa senza intervento',
  confermata: 'Confermato: è tutto a posto',
  riaperta: 'Riaperta: il problema c’è ancora',
  impianto_indicato: 'Impianto indicato',
  incaricato: 'Incaricato',
  prossima_azione: 'Aggiornamento promesso',
  passata: 'Cambio di chi la segue',
  collegata: 'Collegata a una pratica',
  scollegata: 'Tolta dalla pratica',
  orari_proposti: 'Orari proposti',
  proposta_ritirata: 'Proposta di orario ritirata',
  orario_scelto: 'Appuntamento confermato dal residente',
  orario_alternativo: 'Chiesto un altro orario',
  richiamata_chiesta: 'Chiesto di essere richiamato',
  alternativa_accettata: 'Appuntamento confermato',
  visita_annullata: 'Visita annullata',
  visita_saltata: 'Visita saltata',
  lavoro_parziale: 'Visita fatta, serve altro lavoro',
  aggiornamento: 'Aggiornamento',
  dettagli_aggiunti: 'Dettagli aggiunti dal residente',
  promemoria_impostato: 'Promemoria interno',
  promemoria_modificato: 'Promemoria interno modificato',
  promemoria_completato: 'Promemoria interno completato',
  promemoria_annullato: 'Promemoria interno annullato',
}

export function ticketEventView(e: TicketEventRow): { title: string; detail: string | null } {
  const title = EVENT_LABELS[e.event_type] ?? 'Aggiornamento'
  const p = e.payload
  if (p.fascia || p.fasce) {
    return { title, detail: [(p.fasce ?? (p.fascia ? [p.fascia] : [])).map(slotLabel).join(' oppure '), p.testo].filter(Boolean).join('\n') }
  }
  if (e.event_type === 'promemoria_impostato' || e.event_type === 'promemoria_modificato') {
    return { title, detail: [p.testo, p.data ? formatDateIT(p.data) : null].filter(Boolean).join(', ') || null }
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

/** Eventi di lavoro interno. La RLS (063) non glieli dà: qui è la seconda sicura. */
const INTERNAL_EVENTS: readonly TicketEventType[] = [
  'collegata', 'scollegata', 'impianto_indicato', 'promemoria_impostato', 'promemoria_modificato', 'promemoria_completato', 'promemoria_annullato',
]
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
