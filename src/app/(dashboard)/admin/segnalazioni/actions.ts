'use server'

/**
 * Segnalazioni, lato impresa e amministratore. Il perimetro lo decide la RLS
 * (061): la segnalazione si legge col client di sessione, e solo se torna, e
 * solo se chi chiama è chi la segue, si scrive col service client.
 */
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/admin'
import { requireCaller } from '@/lib/require-caller'
import { SISTEMI } from '@/lib/document-classification'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { dayLongIT, nowIT, slotLabel, visitOf, type Slot } from '@/lib/ticket-visits'
import { notifyHandler, notifyResident, ticketWhere } from '@/lib/tickets.server'
import {
  HANDLER_LABELS, STAFF_ACTIONS, GROUP_ACTIONS, canHandle, canStaffDo, cleanTicketText, closeBlock, handlerForRole, isOpenTicket, isStaffAction,
  parseStaffAction, parseTicketDraft, ticketHeadline, type StaffAction, type StaffInput, type TicketHandler, type TicketRow, type TicketStatus,
} from '@/lib/tickets'

type Result = { ok: true } | { ok: false; error: string }
type Caller = { userId: string; role: 'client' | 'admin' | 'super_admin'; fullName: string | null }
const RETRY = 'Non è stato possibile salvare. Riprova tra poco.'
const CHANGED = 'Lo stato è cambiato nel frattempo. Aggiorna la pagina.'

const ROW = 'id, residence_id, unit_id, number, scope, description, status, sistema, handler, group_id, created_by, has_resident, next_action, visit_state, visit_reply_by, change_slot, appointment_date, appointment_time, appointment_end'
type Row = Pick<TicketRow, 'id' | 'residence_id' | 'unit_id' | 'number' | 'scope' | 'description' | 'status' | 'sistema' | 'handler' | 'group_id' | 'has_resident'
  | 'next_action' | 'visit_state' | 'visit_reply_by' | 'change_slot' | 'appointment_date' | 'appointment_time' | 'appointment_end'> & { created_by: string | null }

async function readTickets(action: string, ids: string[]): Promise<{ rows: Row[] } | { error: string }> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('tickets').select(ROW).in('id', ids)
  if (error) {
    console.error(`${action}: lettura fallita`, { ids, error })
    return { error: error.code === '22P02' ? 'Segnalazione non trovata.' : RETRY }
  }
  if ((data ?? []).length !== new Set(ids).size) return { error: 'Segnalazione non trovata.' }
  return { rows: data as Row[] }
}

/** Legge UNA segnalazione che chi chiama può gestire. */
async function readMine(action: string, id: unknown, role: string): Promise<{ row: Row } | { error: string }> {
  if (typeof id !== 'string') return { error: 'Segnalazione non trovata.' }
  const read = await readTickets(action, [id])
  if ('error' in read) return read
  if (!canHandle(read.rows[0], role)) return { error: `La segue ${HANDLER_LABELS[read.rows[0].handler].toLowerCase()}: puoi solo guardarla.` }
  return { row: read.rows[0] }
}

async function act(name: string, caller: Caller, t: Row, event: string, to: TicketStatus, data: Record<string, unknown>): Promise<Result> {
  const { data: done, error } = await createServiceClient().rpc('czero_ticket_act', {
    p_ticket_id: t.id, p_event: event, p_from: t.status, p_to: to,
    p_actor_id: caller.userId, p_actor_role: caller.role, p_actor_name: caller.fullName, p_data: data,
  })
  if (error) {
    console.error(`${name}: scrittura fallita`, { userId: caller.userId, ticketId: t.id, event, error })
    return { ok: false, error: RETRY }
  }
  return done ? { ok: true } : { ok: false, error: CHANGED }
}

function refresh() {
  revalidatePath('/admin/segnalazioni', 'layout')
  revalidatePath('/segnalazioni', 'layout')
  revalidatePath('/')
}

/** null = il residente non è avvisato: promemoria e ditta sono appunti interni. `before` è la segnalazione prima dell'atto. */
function residentNotice(action: StaffAction, data: Record<string, unknown>, before: Row): { heading: string; body: string } | null {
  const who = before.handler === 'impresa' ? 'L’impresa' : 'L’amministratore'
  const text = typeof data.testo === 'string' ? data.testo : ''
  const plus = text ? `\n${text}` : ''
  const moved = before.visit_state === 'confermata' ? '\nIl vecchio orario non vale più.' : ''
  const taken = { heading: 'Presa in carico', body: `${who} sta seguendo la tua segnalazione. Per ora non devi fare altro.` }
  switch (action) {
    case 'presa_in_carico': return taken
    // Della ditta il residente non sa niente: per lui la novità è solo che qualcuno se ne occupa.
    case 'incaricato': return before.status === 'nuova' ? taken : null
    case 'domanda': return { heading: 'Una domanda per te', body: `${text}\nApri il portale e rispondi lì, anche con una foto.` }
    case 'cambio_rifiutato': return { heading: 'L’orario non cambia', body: `Il cambio che hai chiesto non è possibile. Resta la visita di ${slotLabel({ data: before.appointment_date ?? '', dalle: before.appointment_time ?? '', alle: before.appointment_end ?? '' })}.${plus}` }
    case 'prossima_azione': return { heading: 'Quando avrai una novità', body: `Entro ${dayLongIT(data.data as string)} ti aggiorniamo su: ${data.azione}. Non è un appuntamento, non devi essere in casa.` }
    case 'aggiornamento': return { heading: 'Aggiornamento', body: text }
    case 'orari_proposti': return {
      heading: 'Scegli un orario',
      body: `Apri il portale e scegli entro ${dayLongIT(data.rispondi_entro as string)}:\n${(data.fasce as Slot[]).map(slotLabel).join('\n')}\nServe qualcuno in casa. Se non va bene, puoi proporre un altro orario.${moved}${plus}`,
    }
    case 'proposta_ritirata': return { heading: 'Orari non più validi', body: `Gli orari che ti avevamo proposto non valgono più. Ti scriviamo quando c’è una novità.${plus}` }
    case 'alternativa_accettata':
    case 'appuntamento_fissato': return {
      heading: 'Visita confermata',
      body: `Il tecnico viene ${slotLabel(data.fascia as Slot)}.${data.presenza === false ? '\nNon serve che tu sia in casa.' : '\nServe qualcuno in casa.'}${moved}${plus}`,
    }
    case 'visita_annullata': return { heading: 'Visita annullata', body: `La visita non si fa più: ${text}\nLa segnalazione resta aperta.` }
    case 'visita_saltata': return { heading: 'Visita da riprogrammare', body: `La visita non è andata a buon fine: ${text}\nTi proponiamo un nuovo orario.` }
    case 'lavoro_parziale': return { heading: 'Serve un altro intervento', body: `${text}\nLa segnalazione resta aperta. Ti scriviamo per il prossimo passo.` }
    case 'risolta': return { heading: 'Il problema è risolto?', body: `Cosa è stato fatto: ${text}\nApri il portale e conferma, oppure dicci che il problema c’è ancora.` }
    case 'respinta': return { heading: 'Segnalazione chiusa', body: text }
    case 'promemoria_impostato':
    case 'promemoria_modificato':
    case 'promemoria_completato':
    case 'promemoria_annullato':
    case 'novita_vista':
    case 'ditta_tolta':
    case 'ditta_risposta':
      return null
  }
}

/** Una email per residente, sulla SUA segnalazione: nessuno vede quelle degli altri. */
async function tellResident(t: Row, action: StaffAction, data: Record<string, unknown>) {
  const notice = residentNotice(action, data, t)
  if (notice) await notifyResident(t.created_by, { ticketId: t.id, number: t.number, title: ticketHeadline(t), where: await ticketWhere(t.unit_id), ...notice })
}

export async function actOnTicket(input: { id: unknown; action: unknown; seen: unknown } & StaffInput): Promise<Result> {
  const name = 'actOnTicket'
  const caller = await requireCaller(name, ['super_admin', 'admin'])
  if ('error' in caller) return { ok: false, error: caller.error }
  if (!isStaffAction(input.action)) return { ok: false, error: 'Azione non valida.' }
  const now = nowIT()
  const parsed = parseStaffAction(input.action, input, now)
  if (!parsed.ok) return parsed
  const read = await readMine(name, input.id, caller.role)
  if ('error' in read) return { ok: false, error: read.error }
  const t = read.row
  if (!canStaffDo(input.action, t.status)) return { ok: false, error: CHANGED }
  // La pagina aperta deve mostrare la visita com'è adesso: il residente può aver risposto nel frattempo.
  if ((t.visit_state ?? '') !== input.seen) return { ok: false, error: CHANGED }
  if (input.action === 'orari_proposti' && !t.has_resident) return { ok: false, error: 'Questa unità non ha un residente nel portale: usa Orario già concordato.' }
  if ((input.action === 'aggiornamento' || input.action === 'domanda') && !t.has_resident) return { ok: false, error: 'Questa segnalazione non ha un residente nel portale.' }
  if (input.action === 'risolta' || input.action === 'respinta') {
    const block = closeBlock(t, now, input.action)
    if (block) return { ok: false, error: block }
  }
  if ((input.action === 'orari_proposti' || input.action === 'appuntamento_fissato') && visitOf(t, now) === 'da_verificare') {
    return { ok: false, error: 'Prima registra com’è andata la visita, poi ne fissi un’altra.' }
  }

  const result = await act(name, caller, t, input.action, STAFF_ACTIONS[input.action].to, { ...parsed.data, visita_vista: input.seen })
  if (!result.ok) return result
  await tellResident(t, input.action, parsed.data)
  refresh()
  return { ok: true }
}

/** Impianto coinvolto: serve a trovare il fornitore. Dato interno dell'impresa, il residente non è avvisato. */
export async function setTicketSistema(input: { id: unknown; sistema: unknown }): Promise<Result> {
  const name = 'setTicketSistema'
  const caller = await requireCaller(name, ['super_admin'])
  if ('error' in caller) return { ok: false, error: caller.error }
  if (typeof input.sistema !== 'string' || !(SISTEMI as string[]).includes(input.sistema)) return { ok: false, error: 'Scegli un impianto.' }
  const read = await readMine(name, input.id, caller.role)
  if ('error' in read) return { ok: false, error: read.error }
  if (read.row.sistema === input.sistema) return { ok: true }
  const result = await act(name, caller, read.row, 'impianto_indicato', read.row.status, { sistema: input.sistema })
  if (result.ok) refresh()
  return result
}

/** Passa una segnalazione delle parti comuni tra impresa e amministratore. */
export async function handOverTicket(input: { id: unknown }): Promise<Result> {
  const name = 'handOverTicket'
  const caller = await requireCaller(name, ['super_admin', 'admin'])
  if ('error' in caller) return { ok: false, error: caller.error }
  const read = await readMine(name, input.id, caller.role)
  if ('error' in read) return { ok: false, error: read.error }
  const t = read.row
  if (t.scope !== 'parti_comuni') return { ok: false, error: 'I problemi dentro gli appartamenti li segue l’impresa.' }
  if (!isOpenTicket(t.status)) return { ok: false, error: 'La segnalazione è già chiusa.' }
  const to: TicketHandler = t.handler === 'impresa' ? 'amministratore' : 'impresa'

  if (to === 'amministratore') {
    const { count, error } = await createServiceClient()
      .from('admin_assignments').select('id', { count: 'exact', head: true }).eq('residence_id', t.residence_id)
    if (error) {
      console.error(`${name}: lettura amministratore fallita`, { residenceId: t.residence_id, error })
      return { ok: false, error: RETRY }
    }
    if (!count) return { ok: false, error: 'Questa residenza non ha ancora un amministratore.' }
  }
  const result = await act(name, caller, t, 'passata', t.status, { handler: to })
  if (!result.ok) return result
  await notifyHandler(t.residence_id, to, {
    ticketId: t.id, number: t.number, title: ticketHeadline(t), where: await ticketWhere(t.unit_id),
    heading: 'Ti è stata passata una segnalazione', body: `Prima la seguiva ${HANDLER_LABELS[t.handler].toLowerCase()}. Ora tocca a te.`,
  })
  refresh()
  return { ok: true }
}

/** Richiesta arrivata a voce: la registra chi l'ha ricevuta, per conto del residente. */
export async function registerTicket(input: { unitId: unknown; spot: unknown; detail: unknown; description: unknown }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const name = 'registerTicket'
  const caller = await requireCaller(name, ['super_admin', 'admin'])
  if ('error' in caller) return { ok: false, error: caller.error }
  if (typeof input.unitId !== 'string' || !input.unitId) return { ok: false, error: 'Scegli l’unità.' }
  const parsed = parseTicketDraft(input)
  if (!parsed.ok) return parsed
  if (caller.role === 'admin' && parsed.draft.scope !== 'parti_comuni') {
    return { ok: false, error: 'Puoi registrare solo problemi delle parti comuni.' }
  }

  // La RLS su units dice se l'unità è in una residenza di chi chiama.
  const supabase = await createClient()
  const { data: unit, error } = await supabase.from('units').select('id').eq('id', input.unitId).maybeSingle()
  if (error) {
    console.error(`${name}: lettura unità fallita`, { userId: caller.userId, error })
    return { ok: false, error: RETRY }
  }
  if (!unit) return { ok: false, error: 'Unità non trovata.' }

  const svc = createServiceClient()
  // Se la casa ha un residente attivo la segnalazione diventa anche sua: la vede e riceve gli aggiornamenti.
  const { data: members, error: membersError } = await svc
    .from('unit_members').select('profile_id, is_primary, profiles!inner(role)')
    .eq('unit_id', unit.id).is('ended_at', null).eq('profiles.role', 'client').order('is_primary', { ascending: false }).limit(1)
  if (membersError) {
    console.error(`${name}: lettura residente fallita`, { unitId: unit.id, error: membersError })
    return { ok: false, error: RETRY }
  }
  const residentId = (members?.[0]?.profile_id as string | undefined) ?? null

  const { data, error: createError } = await svc.rpc('czero_ticket_create', {
    p_residence_id: null, p_unit_id: unit.id, p_created_by: residentId, p_actor_id: caller.userId, p_actor_role: caller.role, p_actor_name: caller.fullName,
    p_source: 'telefono', p_scope: parsed.draft.scope, p_place: parsed.draft.place, p_description: parsed.draft.description, p_photos: [],
  })
  const created = (Array.isArray(data) ? data[0] : data) as
    { ticket_id: string; ticket_number: number; ticket_handler: TicketHandler; ticket_residence_id: string } | null
  if (createError || !created) {
    console.error(`${name}: creazione fallita`, { userId: caller.userId, error: createError })
    return { ok: false, error: RETRY }
  }

  const notice = { ticketId: created.ticket_id, number: created.ticket_number, title: ticketHeadline(parsed.draft), where: await ticketWhere(unit.id as string) }
  await Promise.all([
    notifyResident(residentId, { ...notice, heading: 'Segnalazione registrata', body: 'Abbiamo registrato la richiesta che ci hai fatto a voce. Da qui puoi seguirla.' }),
    created.ticket_handler !== handlerForRole(caller.role)
      ? notifyHandler(created.ticket_residence_id, created.ticket_handler, { ...notice, heading: 'Nuova segnalazione', body: 'È stata registrata una richiesta arrivata a voce.' })
      : null,
  ])
  refresh()
  return { ok: true, id: created.ticket_id }
}

// ── Pratiche: più segnalazioni dello stesso problema nelle parti comuni ──────

/** Crea una pratica con le segnalazioni scelte, oppure le aggiunge a una che esiste. */
export async function groupTickets(input: { ids: unknown; groupId?: unknown; title?: unknown }): Promise<{ ok: true; groupId: string } | { ok: false; error: string }> {
  const name = 'groupTickets'
  const caller = await requireCaller(name, ['super_admin', 'admin'])
  if ('error' in caller) return { ok: false, error: caller.error }
  const ids = Array.isArray(input.ids) ? [...new Set(input.ids.filter((x): x is string => typeof x === 'string'))] : []
  const existing = typeof input.groupId === 'string' && input.groupId ? input.groupId : null
  if (ids.length > 50 || ids.length < (existing ? 1 : 2)) return { ok: false, error: 'Scegli almeno un’altra segnalazione da collegare.' }

  const read = await readTickets(name, ids)
  if ('error' in read) return { ok: false, error: read.error }
  const residenceId = read.rows[0].residence_id
  if (!read.rows.every(t => t.residence_id === residenceId && t.scope === 'parti_comuni' && canHandle(t, caller.role) && t.group_id === null && isOpenTicket(t.status))) {
    return { ok: false, error: 'Si collegano solo segnalazioni aperte delle parti comuni, della stessa residenza e seguite da te.' }
  }

  let groupId = existing
  if (existing) {
    const { data, error } = await (await createClient()).from('ticket_groups').select('id').eq('id', existing).eq('residence_id', residenceId).maybeSingle()
    if (error) {
      console.error(`${name}: lettura pratica fallita`, { existing, error })
      return { ok: false, error: RETRY }
    }
    if (!data) return { ok: false, error: 'Pratica non trovata.' }
  } else {
    const title = cleanTicketText(input.title).replace(/\s+/g, ' ')
    if (title.length < 3 || title.length > 80) return { ok: false, error: 'Dai un nome alla pratica, per esempio “Infiltrazione dal tetto”.' }
    const { data, error } = await createServiceClient()
      .from('ticket_groups').insert({ residence_id: residenceId, title, created_by: caller.userId }).select('id').single()
    if (error || !data) {
      console.error(`${name}: creazione pratica fallita`, { userId: caller.userId, error })
      return { ok: false, error: RETRY }
    }
    groupId = data.id as string
  }
  for (const t of read.rows) {
    const result = await act(name, caller, t, 'collegata', t.status, { group_id: groupId as string })
    if (!result.ok) { refresh(); return result }
  }
  refresh()
  return { ok: true, groupId: groupId as string }
}

export async function ungroupTicket(input: { id: unknown }): Promise<Result> {
  const name = 'ungroupTicket'
  const caller = await requireCaller(name, ['super_admin', 'admin'])
  if ('error' in caller) return { ok: false, error: caller.error }
  const read = await readMine(name, input.id, caller.role)
  if ('error' in read) return { ok: false, error: read.error }
  if (!read.row.group_id) return { ok: true }
  const result = await act(name, caller, read.row, 'scollegata', read.row.status, {})
  if (result.ok) refresh()
  return result
}

/**
 * Un aggiornamento per tutta la pratica: vale per ogni segnalazione su cui
 * l'atto è possibile, e ogni residente riceve la sua email.
 */
export async function actOnGroup(input: { groupId: unknown; action: unknown } & StaffInput): Promise<{ ok: true; done: number; skipped: number } | { ok: false; error: string }> {
  const name = 'actOnGroup'
  const caller = await requireCaller(name, ['super_admin', 'admin'])
  if ('error' in caller) return { ok: false, error: caller.error }
  if (typeof input.groupId !== 'string' || !isStaffAction(input.action) || !GROUP_ACTIONS.includes(input.action)) return { ok: false, error: 'Azione non valida.' }
  const action = input.action
  const now = nowIT()
  const parsed = parseStaffAction(action, input, now)
  if (!parsed.ok) return parsed

  const { data, error } = await (await createClient()).from('tickets').select(ROW).eq('group_id', input.groupId)
  if (error) {
    console.error(`${name}: lettura fallita`, { groupId: input.groupId, error })
    return { ok: false, error: RETRY }
  }
  const rows = (data ?? []) as Row[]
  const closing = action === 'risolta' || action === 'respinta'
  const possible = rows.filter(t => canHandle(t, caller.role) && canStaffDo(action, t.status))
  const targets = possible.filter(t => !closing || closeBlock(t, now, action) === null)
  if (targets.length === 0 && possible.length > 0) return { ok: false, error: (closing ? closeBlock(possible[0], now, action) : null) ?? RETRY }
  if (targets.length === 0) return { ok: false, error: 'In questa pratica non c’è nessuna segnalazione su cui farlo.' }

  let done = 0
  for (const t of targets) {
    const result = await act(name, caller, t, action, STAFF_ACTIONS[action].to, parsed.data)
    if (!result.ok) continue
    done++
    await tellResident(t, action, parsed.data)
  }
  refresh()
  return done > 0 ? { ok: true, done, skipped: rows.length - done } : { ok: false, error: RETRY }
}

/**
 * Osservazioni di un rapporto tecnico che l'amministratore vuole seguire.
 * Diventano segnalazioni delle parti comuni, senza residente. La voce decide la
 * residenza: dal browser arrivano solo i testi, già rivisti dalla persona.
 */
export async function trackObservations(input: { itemId: unknown; observations: unknown }): Promise<{ ok: true; created: number } | { ok: false; error: string }> {
  const name = 'trackObservations'
  const caller = await requireCaller(name, ['admin'])
  if ('error' in caller) return { ok: false, error: caller.error }
  const list = (Array.isArray(input.observations) ? input.observations : []).slice(0, 10).flatMap((o: unknown) => {
    const v = (typeof o === 'object' && o !== null ? o : {}) as { text?: unknown; due?: unknown }
    const text = cleanTicketText(v.text)
    return text.length >= 5 ? [{ text, due: v.due }] : []
  })
  if (typeof input.itemId !== 'string' || list.length === 0) return { ok: false, error: 'Niente da registrare.' }

  const supabase = await createClient()
  const { data: item, error } = await supabase
    .from('maintenance_items').select('residence_id, maintenance_templates(category)').eq('id', input.itemId).maybeSingle()
  if (error) {
    console.error(`${name}: lettura voce fallita`, { itemId: input.itemId, error })
    return { ok: false, error: RETRY }
  }
  const { data: assignment, error: assignmentError } = item
    ? await supabase.from('admin_assignments').select('id').eq('profile_id', caller.userId).eq('residence_id', item.residence_id).maybeSingle()
    : { data: null, error: null }
  if (assignmentError) {
    console.error(`${name}: lettura assegnazione fallita`, { itemId: input.itemId, error: assignmentError })
    return { ok: false, error: RETRY }
  }
  if (!item || !assignment) return { ok: false, error: 'Manutenzione non trovata.' }

  const category = normalizeEmbed<{ category: string }>(item.maintenance_templates)?.category
  const place = category === 'Ascensore' ? 'Ascensore' : category === 'Coperture' ? 'Tetto o facciata' : 'Locale tecnico'
  const now = nowIT()
  const svc = createServiceClient()
  let created = 0
  for (const o of list) {
    const { data, error: createError } = await svc.rpc('czero_ticket_create', {
      p_residence_id: item.residence_id, p_unit_id: null, p_created_by: null, p_actor_id: caller.userId, p_actor_role: caller.role, p_actor_name: caller.fullName,
      p_source: 'rapporto', p_scope: 'parti_comuni', p_place: place, p_description: o.text, p_photos: [],
    })
    const id = ((Array.isArray(data) ? data[0] : data) as { ticket_id: string } | null)?.ticket_id
    if (createError || !id) {
      console.error(`${name}: creazione fallita`, { itemId: input.itemId, error: createError })
      continue
    }
    created++
    // La scadenza scritta nel rapporto diventa il promemoria di chi la segue: qui non c'è un residente da avvisare.
    const step = parseStaffAction('promemoria_impostato', { text: 'Sistemare quanto indicato nel rapporto', date: o.due }, now)
    if (!step.ok) continue
    const { error: stepError } = await svc.rpc('czero_ticket_act', {
      p_ticket_id: id, p_event: 'promemoria_impostato', p_from: 'nuova', p_to: 'in_lavorazione',
      p_actor_id: caller.userId, p_actor_role: caller.role, p_actor_name: caller.fullName, p_data: step.data,
    })
    if (stepError) console.error(`${name}: scadenza non salvata`, { ticketId: id, stepError })
  }
  refresh()
  return created === list.length ? { ok: true, created } : { ok: false, error: `Registrate ${created} osservazioni su ${list.length}. Aggiungi le altre a mano da Parti comuni.` }
}
