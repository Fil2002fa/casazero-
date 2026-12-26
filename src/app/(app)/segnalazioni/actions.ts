'use server'

/**
 * Segnalazioni, lato residente. L'unità viene sempre dalla membership attiva,
 * mai dal browser. La visibilità di una segnalazione la decide la RLS (061),
 * letta col client di sessione PRIMA di ogni scrittura col service client.
 */
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/admin'
import { requireCaller } from '@/lib/require-caller'
import { getActiveUnitId } from '@/lib/resident-active-unit.server'
import { MAGIC_BYTES_NEEDED, isResidentDocPathFor, matchesMagicBytes, residentDocPath } from '@/lib/resident-document-upload'
import { canResidentDo, isValidSlot, nowIT, slotIsOver, slotLabel, visitOf, type ResidentVisitAction, type Slot } from '@/lib/ticket-visits'
import { notifyHandler, notifyResident, ticketWhere } from '@/lib/tickets.server'
import {
  TICKET_BUCKET, TICKET_MAX_OPEN_PER_UNIT, TICKET_MAX_PHOTOS, TICKET_MAX_PHOTO_BYTES,
  awaitsConfirmation, cleanTicketText, isOpenTicket, parseTicketDraft, ticketTitle, type TicketHandler, type TicketRow,
} from '@/lib/tickets'

type Fail = { ok: false; error: string }
const RETRY = 'Non è stato possibile inviare la segnalazione. Riprova tra poco.'

/** Indirizzi firmati per caricare le foto, uno per foto, nella cartella della propria unità. */
export async function createTicketPhotoUrls(count: unknown): Promise<{ ok: true; uploads: { path: string; token: string }[] } | Fail> {
  const action = 'createTicketPhotoUrls'
  const caller = await requireCaller(action, ['client'])
  if ('error' in caller) return { ok: false, error: caller.error }
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > TICKET_MAX_PHOTOS) {
    return { ok: false, error: `Puoi aggiungere al massimo ${TICKET_MAX_PHOTOS} foto.` }
  }
  const unit = await getActiveUnitId(await createClient(), caller.userId, action)
  if ('error' in unit) return { ok: false, error: unit.error }

  const storage = createServiceClient().storage.from(TICKET_BUCKET)
  const uploads: { path: string; token: string }[] = []
  for (let i = 0; i < count; i++) {
    const path = residentDocPath(unit.unitId, crypto.randomUUID(), 'image/jpeg')
    if (!path) return { ok: false, error: RETRY }
    const { data, error } = await storage.createSignedUploadUrl(path)
    if (error || !data) {
      console.error(`${action}: firma fallita`, { userId: caller.userId, error })
      return { ok: false, error: RETRY }
    }
    uploads.push({ path, token: data.token })
  }
  return { ok: true, uploads }
}

export async function createTicket(input: { scope: unknown; place: unknown; description: unknown; photos: unknown }): Promise<{ ok: true; id: string } | Fail> {
  const action = 'createTicket'
  const caller = await requireCaller(action, ['client'])
  if ('error' in caller) return { ok: false, error: caller.error }
  const parsed = parseTicketDraft(input)
  if (!parsed.ok) return parsed

  const supabase = await createClient()
  const unit = await getActiveUnitId(supabase, caller.userId, action)
  if ('error' in unit) return { ok: false, error: unit.error }

  const photos = Array.isArray(input.photos) ? input.photos : []
  if (photos.length > TICKET_MAX_PHOTOS || new Set(photos).size !== photos.length ||
      !photos.every((p): p is string => typeof p === 'string' && isResidentDocPathFor(p, unit.unitId, 'image/jpeg'))) {
    console.warn(`${action}: foto non ammesse`, { userId: caller.userId, unitId: unit.unitId })
    return { ok: false, error: RETRY }
  }

  const { count, error: countError } = await supabase
    .from('tickets').select('id', { count: 'exact', head: true }).eq('unit_id', unit.unitId).in('status', ['nuova', 'in_lavorazione'])
  if (countError || count === null) {
    console.error(`${action}: conteggio fallito`, { userId: caller.userId, error: countError })
    return { ok: false, error: RETRY }
  }
  if (count >= TICKET_MAX_OPEN_PER_UNIT) {
    return { ok: false, error: 'Hai già molte segnalazioni aperte. Aspetta una risposta prima di aprirne altre.' }
  }

  const svc = createServiceClient()
  // Il file vero, non quello dichiarato: dimensione e contenuto.
  for (const path of photos as string[]) {
    const { data: blob, error } = await svc.storage.from(TICKET_BUCKET).download(path)
    const valid = !error && blob && blob.size > 0 && blob.size <= TICKET_MAX_PHOTO_BYTES &&
      matchesMagicBytes('image/jpeg', new Uint8Array(await blob.slice(0, MAGIC_BYTES_NEEDED).arrayBuffer()))
    if (!valid) {
      console.error(`${action}: foto non valida`, { userId: caller.userId, path, error })
      return { ok: false, error: 'Una foto non è arrivata. Riprova, oppure invia senza foto.' }
    }
  }

  const { data, error } = await svc.rpc('czero_ticket_create', {
    p_residence_id: null, p_unit_id: unit.unitId, p_created_by: caller.userId, p_actor_id: caller.userId, p_actor_role: caller.role, p_actor_name: caller.fullName,
    p_source: 'portale', p_scope: parsed.draft.scope, p_place: parsed.draft.place, p_description: parsed.draft.description, p_photos: photos,
  })
  const created = (Array.isArray(data) ? data[0] : data) as
    { ticket_id: string; ticket_number: number; ticket_handler: TicketHandler; ticket_residence_id: string } | null
  if (error || !created) {
    console.error(`${action}: creazione fallita`, { userId: caller.userId, error })
    return { ok: false, error: RETRY }
  }

  const base = { ticketId: created.ticket_id, number: created.ticket_number, title: ticketTitle(parsed.draft), where: await ticketWhere(unit.unitId) }
  const handlerName = created.ticket_handler === 'impresa' ? 'L’impresa è stata avvisata' : 'L’amministratore è stato avvisato'
  await Promise.all([
    notifyResident(caller.userId, { ...base, heading: 'Segnalazione ricevuta', body: `${handlerName}. Ti scriviamo quando c’è una novità.` }),
    notifyHandler(created.ticket_residence_id, created.ticket_handler, { ...base, heading: 'Nuova segnalazione', body: 'Un residente ha segnalato un problema. Apri il portale per vedere descrizione e foto.' }),
  ])

  revalidatePath('/')
  revalidatePath('/segnalazioni')
  revalidatePath('/admin/segnalazioni')
  return { ok: true, id: created.ticket_id }
}

function refresh(id: string) {
  revalidatePath('/')
  revalidatePath('/segnalazioni')
  revalidatePath(`/segnalazioni/${id}`)
  revalidatePath('/admin/segnalazioni', 'layout')
}

/** "Il problema è risolto?" Sì chiude per sempre, No riporta la segnalazione all'impresa. */
export async function answerTicket(input: { id: unknown; solved: unknown; note: unknown }): Promise<{ ok: true } | Fail> {
  const action = 'answerTicket'
  const caller = await requireCaller(action, ['client'])
  if ('error' in caller) return { ok: false, error: caller.error }
  if (typeof input.id !== 'string' || typeof input.solved !== 'boolean') return { ok: false, error: 'Risposta non valida.' }
  const note = cleanTicketText(input.note)

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tickets').select('id, residence_id, unit_id, number, scope, place, status, confirmed_at, has_resident, handler').eq('id', input.id).maybeSingle()
  if (error) {
    console.error(`${action}: lettura fallita`, { userId: caller.userId, error })
    return { ok: false, error: 'Non è stato possibile salvare la risposta. Riprova tra poco.' }
  }
  const t = data as Pick<TicketRow, 'id' | 'residence_id' | 'unit_id' | 'number' | 'scope' | 'place' | 'status' | 'confirmed_at' | 'has_resident' | 'handler'> | null
  if (!t) return { ok: false, error: 'Segnalazione non trovata.' }
  if (!awaitsConfirmation(t)) return { ok: false, error: 'Hai già risposto, oppure lo stato è cambiato. Aggiorna la pagina.' }

  const { data: done, error: actError } = await createServiceClient().rpc('czero_ticket_act', {
    p_ticket_id: t.id, p_event: input.solved ? 'confermata' : 'riaperta', p_from: 'risolta', p_to: input.solved ? 'risolta' : 'in_lavorazione',
    p_actor_id: caller.userId, p_actor_role: caller.role, p_actor_name: caller.fullName,
    p_data: input.solved || !note ? {} : { testo: note },
  })
  if (actError) {
    console.error(`${action}: scrittura fallita`, { userId: caller.userId, ticketId: t.id, actError })
    return { ok: false, error: 'Non è stato possibile salvare la risposta. Riprova tra poco.' }
  }
  if (!done) return { ok: false, error: 'Lo stato è cambiato nel frattempo. Aggiorna la pagina.' }

  await notifyHandler(t.residence_id, t.handler, {
    ticketId: t.id, number: t.number, title: ticketTitle(t), where: await ticketWhere(t.unit_id),
    heading: input.solved ? 'Problema risolto, confermato' : 'Il problema c’è ancora',
    body: input.solved ? 'Il residente ha confermato che è tutto a posto.' : note || 'Il residente dice che il problema c’è ancora. La trovi in Da fare.',
  })
  refresh(t.id)
  return { ok: true }
}

const VISIT_ACTIONS: readonly ResidentVisitAction[] = ['orario_scelto', 'orario_alternativo', 'richiamata_chiesta', 'visita_saltata']
const VISIT_TITLES: Record<ResidentVisitAction, string> = {
  orario_scelto: 'Appuntamento confermato dal residente',
  orario_alternativo: 'Il residente chiede un altro orario',
  richiamata_chiesta: 'Il residente chiede di essere richiamato',
  visita_saltata: 'Il tecnico non è arrivato',
}
const SAVE_RETRY = 'Non è stato possibile salvare. Riprova tra poco.'
const CHANGED = 'La situazione è cambiata nel frattempo. Aggiorna la pagina.'

/** Il residente e la visita: sceglie, chiede un altro orario, chiede di essere richiamato, dice che nessuno è venuto. */
export async function answerVisit(input: { id: unknown; action: unknown; seen: unknown; slot?: unknown; note?: unknown }): Promise<{ ok: true } | Fail> {
  const name = 'answerVisit'
  const caller = await requireCaller(name, ['client'])
  if ('error' in caller) return { ok: false, error: caller.error }
  const action = VISIT_ACTIONS.find(a => a === input.action)
  if (!action || typeof input.id !== 'string') return { ok: false, error: 'Risposta non valida.' }

  const { data, error } = await (await createClient())
    .from('tickets').select('id, residence_id, unit_id, number, scope, place, status, handler, visit_state, visit_reply_by, visit_access, appointment_date, appointment_time, appointment_end').eq('id', input.id).maybeSingle()
  if (error) {
    console.error(`${name}: lettura fallita`, { userId: caller.userId, error })
    return { ok: false, error: SAVE_RETRY }
  }
  const t = data as Pick<TicketRow, 'id' | 'residence_id' | 'unit_id' | 'number' | 'scope' | 'place' | 'status' | 'handler' | 'visit_state' | 'visit_reply_by' | 'visit_access' | 'appointment_date' | 'appointment_time' | 'appointment_end'> | null
  if (!t) return { ok: false, error: 'Segnalazione non trovata.' }
  const now = nowIT()
  if (t.status !== 'in_lavorazione' || (t.visit_state ?? '') !== input.seen || !canResidentDo(action, visitOf(t, now), t.visit_access, slotIsOver(t, now))) {
    return { ok: false, error: CHANGED }
  }

  const note = cleanTicketText(input.note)
  const payload: { fascia?: Slot; testo?: string } = note ? { testo: note } : {}
  if (action === 'orario_scelto' || action === 'orario_alternativo') {
    if (!isValidSlot(input.slot, now)) {
      return { ok: false, error: action === 'orario_scelto' ? 'Scegli uno degli orari.' : 'Scegli giorno, inizio e fine, da adesso in poi. La fine viene dopo l’inizio.' }
    }
    payload.fascia = { data: input.slot.data, dalle: input.slot.dalle, alle: input.slot.alle }
  }

  // Che la fascia scelta sia tra quelle proposte lo controlla la funzione, nella stessa scrittura.
  const { data: done, error: actError } = await createServiceClient().rpc('czero_ticket_act', {
    p_ticket_id: t.id, p_event: action, p_from: t.status, p_to: t.status,
    p_actor_id: caller.userId, p_actor_role: caller.role, p_actor_name: caller.fullName,
    p_data: { ...payload, visita_vista: input.seen },
  })
  if (actError) {
    console.error(`${name}: scrittura fallita`, { userId: caller.userId, ticketId: t.id, actError })
    return { ok: false, error: SAVE_RETRY }
  }
  if (!done) return { ok: false, error: CHANGED }

  const base = { ticketId: t.id, number: t.number, title: ticketTitle(t), where: await ticketWhere(t.unit_id) }
  const cancelled = t.visit_state === 'confermata' && action !== 'visita_saltata' ? 'Il vecchio orario è annullato: avvisa chi doveva intervenire.' : null
  await Promise.all([
    notifyHandler(t.residence_id, t.handler, {
      ...base, heading: VISIT_TITLES[action],
      body: [payload.fascia ? slotLabel(payload.fascia) : null, note || null, cancelled].filter(Boolean).join('\n') || 'Apri il portale per rispondere.',
    }),
    action === 'orario_scelto' && payload.fascia
      ? notifyResident(caller.userId, { ...base, heading: 'Appuntamento confermato', body: `Il tecnico arriva ${slotLabel(payload.fascia)}. Serve qualcuno in casa.` })
      : null,
  ])
  refresh(t.id)
  return { ok: true }
}

/** Dettagli in più su una segnalazione aperta, senza aprirne un'altra. */
export async function addTicketDetails(input: { id: unknown; text: unknown }): Promise<{ ok: true } | Fail> {
  const name = 'addTicketDetails'
  const caller = await requireCaller(name, ['client'])
  if ('error' in caller) return { ok: false, error: caller.error }
  if (typeof input.id !== 'string') return { ok: false, error: 'Segnalazione non trovata.' }
  const text = cleanTicketText(input.text)
  if (text.length < 5) return { ok: false, error: 'Scrivi qualche parola in più.' }
  const { data: t, error } = await (await createClient())
    .from('tickets').select('id, residence_id, unit_id, number, scope, place, status, handler').eq('id', input.id).maybeSingle()
  if (error) {
    console.error(`${name}: lettura fallita`, { userId: caller.userId, error })
    return { ok: false, error: SAVE_RETRY }
  }
  if (!t) return { ok: false, error: 'Segnalazione non trovata.' }
  if (!isOpenTicket(t.status)) return { ok: false, error: CHANGED }
  const { data: done, error: actError } = await createServiceClient().rpc('czero_ticket_act', {
    p_ticket_id: t.id, p_event: 'dettagli_aggiunti', p_from: t.status, p_to: t.status,
    p_actor_id: caller.userId, p_actor_role: caller.role, p_actor_name: caller.fullName, p_data: { testo: text },
  })
  if (actError) {
    console.error(`${name}: scrittura fallita`, { userId: caller.userId, ticketId: t.id, actError })
    return { ok: false, error: SAVE_RETRY }
  }
  if (!done) return { ok: false, error: CHANGED }
  await notifyHandler(t.residence_id, t.handler, {
    ticketId: t.id, number: t.number, title: ticketTitle(t as Pick<TicketRow, 'scope' | 'place'>), where: await ticketWhere(t.unit_id),
    heading: 'Il residente ha aggiunto dettagli', body: text,
  })
  refresh(t.id)
  return { ok: true }
}
