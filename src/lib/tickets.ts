/**
 * Regole delle segnalazioni (migrazioni 061, 063 e 064) come funzioni pure: stati, chi
 * può fare cosa, testi, controlli. Le usano pagine, moduli e server action, e
 * scripts/verify-tickets.mjs le prova senza avviare l'app.
 * Import relativi: vedi scripts/ts-resolve-hooks.mjs.
 */
import { formatDateIT } from './formatDate'
import { addDaysTo, dayLongIT, isValidSlot, sameSlot, slotLabel, visitOf, type Slot, type VisitState } from './ticket-visits'

export type TicketStatus = 'nuova' | 'in_lavorazione' | 'risolta' | 'respinta'
export type TicketScope = 'appartamento' | 'parti_comuni'
export type TicketEventType =
  | 'creata' | 'presa_in_carico' | 'appuntamento_fissato' | 'risolta'
  | 'respinta' | 'confermata' | 'riaperta' | 'impianto_indicato'
  | 'incaricato' | 'prossima_azione' | 'passata' | 'collegata' | 'scollegata'
  | 'orari_proposti' | 'proposta_ritirata' | 'orario_scelto' | 'orario_alternativo' | 'cambio_rifiutato'
  | 'alternativa_accettata' | 'visita_annullata' | 'visita_saltata' | 'lavoro_parziale'
  | 'aggiornamento' | 'dettagli_aggiunti' | 'domanda' | 'risposta' | 'novita_vista' | 'ditta_tolta' | 'ditta_risposta'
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
  /** Orario chiesto dal residente mentre la visita confermata resta valida. */
  change_slot: Slot | null
  /** Domanda aperta per il residente: una alla volta. */
  question: string | null
  question_by: string | null
  question_at: string | null
  /** Novità del residente non ancora segnata come vista. */
  resident_news: 'risposta' | 'aggiornamento' | null
  reopened: boolean
  reply: string | null
  confirmed_at: string | null
  has_resident: boolean
  created_at: string
  updated_at: string
}

/** Promemoria di lavoro: arriva solo a chi segue la segnalazione (RLS 063). */
export type TicketReminder = { text: string; due_date: string }

/** Chi va sul posto: appunto interno, arriva solo a chi segue la segnalazione (RLS 064). */
export type TicketAssignee = { assignee_name: string | null; assignee_phone: string | null; assignee_reply: 'viene' | 'aspetto' | null; declined_name: string | null }

export const TICKET_SELECT =
  'id, residence_id, unit_id, number, scope, place, description, status, handler, source, group_id, next_action, next_action_date, sistema, appointment_date, appointment_time, appointment_end, visit_state, visit_slots, visit_reply_by, visit_access, change_slot, question, question_by, question_at, resident_news, reopened, reply, confirmed_at, has_resident, created_at, updated_at'

export const TICKET_BUCKET = 'ticket-photos'
export const TICKET_MAX_PHOTOS = 5
export const TICKET_MAX_PHOTO_BYTES = 3 * 1024 * 1024
export const TICKET_MAX_TEXT = 1000
/** Tetto di segnalazioni non chiuse per casa: freno agli invii ripetuti. */
export const TICKET_MAX_OPEN_PER_UNIT = 20

/** Un elenco solo: dentro casa o nelle parti comuni. Il punto preciso si scrive a parte. */
export const COMMON_SPOT = 'Parti comuni'
export const TICKET_SPOTS = ['Bagno', 'Cucina', 'Camera', 'Soggiorno', 'Altro', COMMON_SPOT] as const
/** Con il nome della stanza davanti resta sotto i 200 caratteri di tickets.place. */
export const TICKET_MAX_SPOT_DETAIL = 160

export const TICKET_SCOPE_LABELS: Record<TicketScope, string> = {
  appartamento: 'Il tuo appartamento',
  parti_comuni: 'Parti comuni',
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

export function parseTicketDraft(input: { spot: unknown; detail?: unknown; description: unknown }):
  | { ok: true; draft: TicketDraft }
  | { ok: false; error: string } {
  const description = cleanTicketText(input.description)
  if (description.length < 5) return { ok: false, error: 'Scrivi cosa succede, anche in poche parole.' }
  const spot = TICKET_SPOTS.find(s => s === input.spot)
  if (!spot) return { ok: false, error: 'Scegli dove si trova il problema.' }
  const detail = Array.from(cleanTicketText(input.detail).replace(/\s+/g, ' ')).slice(0, TICKET_MAX_SPOT_DETAIL).join('').trim()
  const named = spot !== 'Altro' && spot !== COMMON_SPOT
  return {
    ok: true,
    draft: { scope: spot === COMMON_SPOT ? 'parti_comuni' : 'appartamento', place: !detail ? (named ? spot : 'Altro') : named ? `${spot}, ${detail}` : detail, description },
  }
}

/**
 * Atti di chi segue la segnalazione (impresa o amministratore): da quali stati
 * si può, e dove portano. `to: null` = lo stato non cambia, tranne che una
 * segnalazione nuova su cui qualcuno agisce diventa in lavorazione.
 */
export const STAFF_ACTIONS = {
  presa_in_carico:      { from: ['nuova'], to: 'in_lavorazione' },
  orari_proposti:       { from: ['nuova', 'in_lavorazione'], to: 'in_lavorazione' },
  proposta_ritirata:    { from: ['in_lavorazione'], to: 'in_lavorazione' },
  alternativa_accettata:{ from: ['in_lavorazione'], to: 'in_lavorazione' },
  visita_annullata:     { from: ['in_lavorazione'], to: 'in_lavorazione' },
  visita_saltata:       { from: ['in_lavorazione'], to: 'in_lavorazione' },
  lavoro_parziale:      { from: ['in_lavorazione'], to: 'in_lavorazione' },
  cambio_rifiutato:     { from: ['in_lavorazione'], to: 'in_lavorazione' },
  domanda:              { from: ['nuova', 'in_lavorazione'], to: 'in_lavorazione' },
  novita_vista:         { from: ['nuova', 'in_lavorazione'], to: 'in_lavorazione' },
  ditta_tolta:          { from: ['in_lavorazione'], to: 'in_lavorazione' },
  ditta_risposta:       { from: ['in_lavorazione'], to: 'in_lavorazione' },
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
export const GROUP_ACTIONS: readonly StaffAction[] = ['presa_in_carico', 'prossima_azione', 'aggiornamento', 'risolta', 'respinta']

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

/** Orari tra cui può scegliere il residente. */
export const MAX_SLOTS = 3

export type StaffInput = { text?: unknown; date?: unknown; slots?: unknown; access?: unknown; phone?: unknown; answer?: unknown }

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
    case 'novita_vista':
    case 'ditta_tolta':
      return { ok: true, data: note }
    case 'incaricato': {
      if (one.length < 2 || one.length > 80) return { ok: false, error: 'Scrivi il nome della ditta o della persona.' }
      const phone = typeof input.phone === 'string' ? input.phone.replace(/[^\d+ ]/g, '').replace(/\s+/g, ' ').trim() : ''
      if (phone && (phone.length < 5 || phone.length > 30)) return { ok: false, error: 'Il numero di telefono non sembra giusto.' }
      return { ok: true, data: { incaricato: one, ...(phone ? { telefono: phone } : {}) } }
    }
    case 'ditta_risposta':
      if (input.answer !== 'viene' && input.answer !== 'aspetto' && input.answer !== 'non_puo') return { ok: false, error: 'Scegli cosa ti ha detto la ditta.' }
      return { ok: true, data: { risposta: input.answer } }
    case 'domanda':
      if (text.length < 5 || text.length > 500) return { ok: false, error: 'Scrivi la domanda, in una o due frasi.' }
      return { ok: true, data: { testo: text } }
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
      if (slots.length < 1 || slots.length > MAX_SLOTS || !slots.every(s => isValidSlot(s, now))) {
        return { ok: false, error: 'Per ogni orario scegli giorno, inizio e fine. La fine viene dopo l’inizio.' }
      }
      const clean = slots.map(s => ({ data: s.data, dalle: s.dalle, alle: s.alle })) as Slot[]
      if (clean.some((s, i) => clean.slice(0, i).some(o => sameSlot(o, s)))) return { ok: false, error: 'Due orari sono uguali.' }
      const first = clean.map(s => s.data).sort()[0]
      if (first <= today) return { ok: false, error: 'Proponi da domani in poi. Per oggi usa Orario già concordato.' }
      // Risponde entro il giorno prima del primo orario.
      return { ok: true, data: { fasce: clean, rispondi_entro: addDaysTo(first, -1), ...note } }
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
    case 'cambio_rifiutato': {
      const s = slots[0] as Slot | undefined
      if (slots.length !== 1 || !s) return { ok: false, error: 'Non c’è un cambio da valutare.' }
      return { ok: true, data: { fascia: { data: s.data, dalle: s.dalle, alle: s.alle }, ...note } }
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
export function closeBlock(t: VisitRow, now: string, action: 'risolta' | 'respinta' = 'respinta'): string | null {
  const v = visitOf(t, now)
  if (v === 'proposta' || v === 'proposta_scaduta') return 'C’è una proposta di orario aperta. Se la visita non serve più, ritirala prima.'
  if (v === 'alternativa') return 'Il residente ha chiesto un altro orario. Rispondigli prima di chiudere.'
  if (v === 'confermata' && action === 'respinta') return `La visita deve ancora avvenire. È fissata per ${dayLongIT(t.appointment_date)}. Se non serve più, annullala prima.`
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
export type TicketStateRow = VisitRow & Pick<TicketRow, 'status' | 'confirmed_at' | 'has_resident' | 'reopened' | 'question' | 'question_by' | 'change_slot'>

/** Stato mostrato. Dice cosa si aspetta, non solo a che punto è. */
export function ticketStatusView(t: TicketStateRow, who: 'residente' | 'impresa', now: string): { label: string; tone: TicketTone } {
  switch (t.status) {
    case 'nuova':
      return { label: who === 'residente' ? 'Inviata' : 'Nuova', tone: 'new' }
    case 'in_lavorazione':
      if (who === 'residente' && t.question) return { label: 'Serve una risposta', tone: 'ask' }
      switch (visitOf(t, now)) {
        case 'proposta': return who === 'residente' ? { label: 'Scegli un orario', tone: 'ask' } : { label: 'Orario proposto', tone: 'work' }
        case 'alternativa': return { label: 'Orario da confermare', tone: 'work' }
        case 'confermata': return { label: 'Visita confermata', tone: 'work' }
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

/** Una domanda senza risposta torna tra le cose da fare dopo questi giorni feriali. */
export const ANSWER_DAYS = 3

/** Obiettivo di prima risposta, in giorni feriali. */
export const FIRST_REPLY_DAYS = 2

/** Tocca al residente: rispondere, scegliere un orario o dire se è risolto. */
export function residentTurn(t: TicketStateRow, now: string): boolean {
  return awaitsConfirmation(t) || (t.status === 'in_lavorazione' && (t.question !== null || visitOf(t, now) === 'proposta'))
}

export function firstName(name: string | null | undefined): string | null {
  return name?.trim().split(/\s+/)[0] || null
}

const whenOf = (t: VisitRow): Slot => ({ data: t.appointment_date ?? '', dalle: t.appointment_time ?? '', alle: t.appointment_end ?? '' })
export function appointmentText(t: VisitRow): string {
  return slotLabel(whenOf(t))
}

/** 'ad Anna', 'a Paolo', oppure 'al residente'. */
export function toName(name: string | null | undefined): string {
  const first = firstName(name)
  return first ? `${/^a/i.test(first) ? 'ad' : 'a'} ${first}` : 'al residente'
}

type ResidentRow = TicketStateRow & Pick<TicketRow, 'next_action' | 'next_action_date' | 'created_at'>

/** A che punto è, in una riga. La visita viene prima di tutto, mai la data più vicina. */
export function residentLine(t: ResidentRow, now: string): string {
  if (awaitsConfirmation(t)) return 'Risolta'
  if (t.status === 'nuova') return `Inviata ${relativeDay(dayIT(t.created_at), now.slice(0, 10))}`
  if (t.status !== 'in_lavorazione') return ticketStatusView(t, 'residente', now).label
  switch (visitOf(t, now)) {
    case 'proposta': return 'Orari da scegliere'
    case 'proposta_scaduta': return 'Gli orari proposti sono scaduti'
    case 'alternativa': return 'Hai chiesto un altro orario'
    case 'confermata': return `Visita ${appointmentText(t)}`
    case 'da_verificare': return `Visita prevista ${appointmentText(t)}`
    case 'da_riprogrammare': return 'Visita da riprogrammare'
    case 'nessuna':
      if (t.next_action && t.next_action_date) return t.next_action_date < now.slice(0, 10) ? 'Aggiornamento in ritardo' : `Aggiornamento entro ${dayLongIT(t.next_action_date)}`
      return t.reopened ? 'Riaperta' : 'Presa in carico'
  }
}

/** Cosa si chiede al residente, o null. */
export function residentAsk(t: TicketStateRow, now: string): string | null {
  if (awaitsConfirmation(t)) return 'È tutto a posto? Rispondi tu'
  if (t.status !== 'in_lavorazione') return null
  if (t.question) return `${firstName(t.question_by) ?? 'Chi la segue'} ti ha fatto una domanda`
  return visitOf(t, now) === 'proposta' ? `Scegli un orario entro ${dayLongIT(t.visit_reply_by)}` : null
}

/** Per Home ed elenco: quello che si chiede e, a parte, a che punto è. Mai la stessa cosa due volte. */
export function residentLines(t: ResidentRow, now: string): { main: string | null; ask: string | null } {
  const ask = residentAsk(t, now)
  const redundant = ask !== null && (awaitsConfirmation(t) || visitOf(t, now) === 'proposta' || visitOf(t, now) === 'nessuna')
  return { main: redundant ? null : residentLine(t, now), ask }
}

/** 'oggi', 'ieri', 'il 12 nov 2026'. */
export function relativeDay(day: string, today: string): string {
  return day === today ? 'oggi' : day === addDaysTo(today, -1) ? 'ieri' : `il ${formatDateIT(day)}`
}

export type TodayRow = { kind: 'ask' | 'visit'; title: string; detail: string; action: string }

/**
 * Le righe di una segnalazione in "La tua casa, oggi": prima quello che si chiede, a parte la
 * visita già fissata. Una domanda e una visita sono due cose diverse, quindi due righe.
 */
export function todayRows(t: ResidentRow & Pick<TicketRow, 'description'>, now: string): TodayRow[] {
  const what = ticketHeadline(t)
  if (awaitsConfirmation(t)) return [{ kind: 'ask', title: 'Il problema è risolto?', detail: what, action: 'Rispondi' }]
  if (t.status !== 'in_lavorazione') return []
  const rows: TodayRow[] = []
  const v = visitOf(t, now)
  if (t.question) rows.push({ kind: 'ask', title: `${firstName(t.question_by) ?? 'Chi la segue'} ti ha fatto una domanda`, detail: t.question, action: 'Rispondi' })
  if (v === 'proposta') rows.push({ kind: 'ask', title: `Scegli un orario entro ${dayLongIT(t.visit_reply_by)}`, detail: what, action: 'Scegli' })
  if (v === 'confermata' || v === 'da_verificare') {
    const when = appointmentText(t)
    rows.push({ kind: 'visit', title: t.change_slot ? 'Hai chiesto un altro orario' : v === 'confermata' ? 'Visita confermata' : 'Visita prevista', detail: `${what}. ${t.change_slot ? 'Per ora resta ' : ''}${t.change_slot ? when : when.charAt(0).toUpperCase() + when.slice(1)}`, action: 'Vedi visita' })
  }
  return rows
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

export type QueueRow = TicketStateRow & Pick<TicketRow, 'created_at' | 'updated_at' | 'next_action' | 'next_action_date' | 'question_at' | 'resident_news'> & { reminder?: TicketReminder | null; residentName?: string | null }

/**
 * Gruppo e motivo, insieme: contatori, elenco e dettaglio vengono da qui.
 * `text` dice la prossima mossa a chi segue, `when` serve a ordinare.
 */
export function staffView(t: QueueRow, now: string): { queue: QueueKey; text: string | null; when: string | null } {
  const today = now.slice(0, 10)
  const name = firstName(t.residentName) ?? 'Il residente'
  if (t.status === 'nuova') {
    const days = workingDaysSince(dayIT(t.created_at), today)
    return days > FIRST_REPLY_DAYS
      ? { queue: 'in_ritardo', text: `Senza risposta da ${days} giorni lavorativi`, when: null }
      : { queue: 'da_prendere', text: t.resident_news ? `Nuova. ${name} ha aggiunto un aggiornamento` : 'Nuova', when: null }
  }
  if (t.status !== 'in_lavorazione') return { queue: awaitsConfirmation(t) ? 'da_confermare' : 'chiuse', text: null, when: null }

  const v = visitOf(t, now)
  const late = (text: string) => ({ queue: 'in_ritardo' as const, text, when: null })
  const todo = (text: string) => ({ queue: 'da_fare' as const, text, when: null })
  if (t.next_action_date && t.next_action_date < today) return late(`Aggiornamento promesso per il ${formatDateIT(t.next_action_date)}: ${t.next_action}`)
  if (v === 'da_verificare' && t.appointment_date && t.appointment_date < today) return late(`Registra com’è andata la visita del ${formatDateIT(t.appointment_date)}`)
  if (t.reminder && t.reminder.due_date < today) return late(`Promemoria del ${formatDateIT(t.reminder.due_date)}: ${t.reminder.text}`)

  if (t.resident_news === 'risposta') return todo(`${name} ha risposto`)
  if (t.resident_news === 'aggiornamento') return todo(`${name} ha aggiunto un aggiornamento`)
  if (t.reopened) return todo('Riaperta: il problema c’è ancora')
  switch (v) {
    case 'da_verificare': return todo('Com’è andata la visita?')
    case 'alternativa': return todo(`${name} chiede un altro orario`)
    case 'proposta_scaduta': return todo(`${name} non ha risposto agli orari`)
    case 'da_riprogrammare': return todo('Visita da riprogrammare')
  }
  if (v === 'confermata' && t.change_slot) return todo(`${name} chiede un altro orario`)
  if (t.reminder?.due_date === today) return todo(`Oggi: ${t.reminder.text}`)
  if (t.next_action_date === today) return todo(`Oggi hai promesso un aggiornamento: ${t.next_action}`)
  if (v === 'confermata') return { queue: 'in_corso', text: `Visita ${appointmentText(t)}`, when: t.appointment_date }
  if (v === 'proposta') return { queue: 'in_corso', text: `${name} sceglie l’orario entro ${dayLongIT(t.visit_reply_by)}`, when: t.visit_reply_by }
  if (t.question && t.question_at) {
    const asked = dayIT(t.question_at)
    return workingDaysSince(asked, today) > ANSWER_DAYS ? todo(`${name} non ha ancora risposto alla domanda`) : { queue: 'in_corso', text: `Aspetti la risposta di ${firstName(t.residentName) ?? 'chi ha segnalato'}`, when: asked }
  }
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
  actor_role?: string | null
  payload: { testo?: string; data?: string; fascia?: Slot; fasce?: Slot[]; rispondi_entro?: string; sistema?: string; foto?: number; origine?: string; incaricato?: string; azione?: string; handler?: string; telefono?: string; risposta?: string; domanda?: string; non_riesce?: boolean }
  created_at: string
}

const EVENT_LABELS: Record<TicketEventType, string> = {
  creata: 'Segnalazione inviata',
  presa_in_carico: 'Presa in carico',
  appuntamento_fissato: 'Visita fissata',
  risolta: 'Segnata come risolta',
  respinta: 'Chiusa senza intervento',
  confermata: 'Confermato: è tutto a posto',
  riaperta: 'Riaperta: il problema c’è ancora',
  impianto_indicato: 'Impianto indicato',
  incaricato: 'Chi mandi',
  prossima_azione: 'Aggiornamento promesso',
  passata: 'Cambio di chi la segue',
  collegata: 'Collegata a una pratica',
  scollegata: 'Tolta dalla pratica',
  orari_proposti: 'Orari proposti',
  proposta_ritirata: 'Proposta di orario ritirata',
  orario_scelto: 'Visita confermata',
  orario_alternativo: 'Chiesto un altro orario',
  cambio_rifiutato: 'Cambio di orario non possibile',
  alternativa_accettata: 'Visita confermata',
  visita_annullata: 'Visita annullata',
  visita_saltata: 'Visita saltata',
  lavoro_parziale: 'Visita fatta, serve altro lavoro',
  aggiornamento: 'Aggiornamento',
  dettagli_aggiunti: 'Aggiornamento inviato',
  domanda: 'Domanda',
  risposta: 'Risposta inviata',
  novita_vista: 'Novità vista',
  ditta_tolta: 'Tolta la ditta',
  ditta_risposta: 'La ditta ha risposto',
  promemoria_impostato: 'Promemoria interno',
  promemoria_modificato: 'Promemoria interno modificato',
  promemoria_completato: 'Promemoria interno completato',
  promemoria_annullato: 'Promemoria interno annullato',
}

const COMPANY_ANSWER: Record<string, string> = { viene: 'Viene', aspetto: 'Deve ancora dire', non_puo: 'Non può venire' }

/** Una riga dello storico, scritta per chi la legge. */
export function ticketEventView(e: TicketEventRow, who: 'residente' | 'impresa'): { title: string; detail: string | null } {
  const title = EVENT_LABELS[e.event_type] ?? 'Aggiornamento'
  const p = e.payload
  const actor = firstName(e.actor_name)
  const staff = who === 'impresa'
  switch (e.event_type) {
    case 'creata':
      if (p.origine === 'telefono') return { title: 'Registrata da una richiesta a voce', detail: null }
      if (p.origine === 'rapporto') return { title: 'Nata da un rapporto tecnico', detail: null }
      return { title: staff && actor ? `${actor} ha segnalato il problema` : title, detail: null }
    case 'domanda': return { title: staff ? 'Domanda al residente' : `${actor ?? 'Chi la segue'} ti ha chiesto`, detail: p.testo ?? null }
    case 'risposta': return { title: staff ? `${actor ?? 'Il residente'} ha risposto` : title, detail: [p.non_riesce ? (staff ? 'Non riesce a farlo.' : 'Non riesco a farlo.') : null, p.testo].filter(Boolean).join('\n') || null }
    case 'dettagli_aggiunti': return { title: staff ? `${actor ?? 'Il residente'} ha aggiunto un aggiornamento` : title, detail: p.testo ?? null }
    case 'incaricato': return { title, detail: p.incaricato ?? null }
    case 'ditta_risposta': return { title, detail: COMPANY_ANSWER[p.risposta ?? ''] ?? null }
    case 'promemoria_impostato':
    case 'promemoria_modificato':
      return { title, detail: [p.testo, p.data ? formatDateIT(p.data) : null].filter(Boolean).join(', ') || null }
    case 'prossima_azione':
      return { title, detail: [p.azione, p.data ? `entro il ${formatDateIT(p.data)}` : null].filter(Boolean).join(', ') || null }
    case 'passata':
      return { title, detail: p.handler === 'impresa' || p.handler === 'amministratore' ? `Ora la segue: ${HANDLER_LABELS[p.handler].toLowerCase()}` : null }
  }
  if (p.fascia || p.fasce) {
    return { title, detail: [(p.fasce ?? (p.fascia ? [p.fascia] : [])).map(slotLabel).join(' oppure '), p.testo].filter(Boolean).join('\n') }
  }
  return { title, detail: p.testo ?? null }
}

/** Eventi di lavoro interno. La RLS (064) non glieli dà: qui è la seconda sicura. */
const INTERNAL_EVENTS: readonly TicketEventType[] = [
  'collegata', 'scollegata', 'impianto_indicato', 'promemoria_impostato', 'promemoria_modificato', 'promemoria_completato', 'promemoria_annullato',
  'incaricato', 'ditta_tolta', 'ditta_risposta', 'novita_vista',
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
