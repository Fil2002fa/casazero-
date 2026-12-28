/**
 * Lettura e notifiche delle segnalazioni, lato server.
 *
 * Le letture usano il client di SESSIONE: decide la RLS (061). Il service
 * client serve solo a firmare le foto di segnalazioni già lette e alle email.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/admin'
import { getEmailForProfile } from '@/lib/notification-recipients'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { unitLabelWithPrefix } from '@/lib/formatUnitLabel'
import { emailTicket, sendEmail } from '@/lib/notifications'
import { TICKET_BUCKET, TICKET_SELECT, type TicketEventRow, type TicketHandler, type TicketRow } from '@/lib/tickets'

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
const PHOTO_URL_SECONDS = 60 * 60

export type TicketDetail = { ticket: TicketRow; events: TicketEventRow[]; photos: string[]; eventPhotos: Record<string, string[]>; photosMissing: boolean }

/** null = non esiste o non è visibile. 'error' = guasto tecnico: "riprova", mai "non trovato". */
export async function loadTicket(supabase: SupabaseClient, id: string): Promise<TicketDetail | null | 'error'> {
  const { data: ticket, error } = await supabase.from('tickets').select(TICKET_SELECT).eq('id', id).maybeSingle()
  if (error) {
    // 22P02: l'id nell'indirizzo non è un uuid. Per chi guarda, non esiste.
    if (error.code === '22P02') return null
    console.error('[tickets] lettura segnalazione fallita', { id, error })
    return 'error'
  }
  if (!ticket) return null

  const [events, photos] = await Promise.all([
    supabase.from('ticket_events').select('id, event_type, actor_name, actor_role, payload, created_at').eq('ticket_id', id).order('created_at', { ascending: true }),
    supabase.from('ticket_photos').select('storage_path, event_id').eq('ticket_id', id).order('position', { ascending: true }),
  ])
  if (events.error || photos.error) {
    console.error('[tickets] lettura storico o foto fallita', { id, events: events.error, photos: photos.error })
    return 'error'
  }

  const rows = (photos.data ?? []) as { storage_path: string; event_id: string | null }[]
  const urls: string[] = []
  const eventPhotos: Record<string, string[]> = {}
  let shown = 0
  if (rows.length > 0) {
    const { data: signed, error: signError } = await createServiceClient().storage.from(TICKET_BUCKET).createSignedUrls(rows.map(r => r.storage_path), PHOTO_URL_SECONDS)
    if (signError) console.error('[tickets] firma foto fallita', { id, signError })
    // Stesso ordine della richiesta: la riga dice se la foto è della segnalazione o di una risposta.
    for (const [i, s] of (signed ?? []).entries()) {
      if (!s.signedUrl || s.error) continue
      shown++
      const event = rows[i].event_id
      if (event) (eventPhotos[event] ??= []).push(s.signedUrl)
      else urls.push(s.signedUrl)
    }
  }
  return {
    ticket: ticket as TicketRow,
    events: (events.data ?? []) as TicketEventRow[],
    photos: urls,
    eventPhotos,
    photosMissing: shown < rows.length,
  }
}

/**
 * Email a chi deve agire o sapere. Non solleva mai: la segnalazione è già
 * scritta, un'email persa non deve sembrare un salvataggio fallito.
 */
async function sendTicketEmails(profileIds: string[], build: () => { subject: string; html: string }) {
  try {
    const svc = createServiceClient()
    for (const profileId of profileIds) {
      const to = await getEmailForProfile(svc, profileId)
      if (!to) continue
      const result = await sendEmail({ to, ...build() })
      if (result.status === 'error') console.error('[tickets] email non inviata', { profileId, message: result.message })
    }
  } catch (err) {
    console.error('[tickets] notifiche fallite', err)
  }
}

export type TicketNotice = { ticketId: string; number: number; title: string; where: string; heading: string; body: string }

/** Avvisa chi segue la segnalazione: l'impresa, o l'amministratore della residenza. */
export async function notifyHandler(residenceId: string, handler: TicketHandler, notice: TicketNotice) {
  const svc = createServiceClient()
  let ids: string[] = []
  if (handler === 'amministratore') {
    const { data, error } = await svc.from('admin_assignments').select('profile_id').eq('residence_id', residenceId)
    if (error) {
      console.error('[tickets] amministratore non leggibile', { residenceId, error })
      return
    }
    ids = (data ?? []).map(a => a.profile_id as string)
  } else {
    const { data: residence, error } = await svc.from('residences').select('builder_id').eq('id', residenceId).maybeSingle()
    if (error || !residence) {
      console.error('[tickets] residenza non leggibile, impresa non avvisata', { residenceId, error })
      return
    }
    const { data: people, error: peopleError } = await svc
      .from('profiles').select('id').eq('role', 'super_admin').eq('builder_id', residence.builder_id)
    if (peopleError) {
      console.error('[tickets] destinatari impresa non leggibili', { residenceId, error: peopleError })
      return
    }
    ids = (people ?? []).map(p => p.id as string)
  }
  await sendTicketEmails(ids, () => ({
    subject: `${notice.heading}: segnalazione n. ${notice.number}, ${notice.title}`,
    html: emailTicket({ ...notice, actionUrl: `${APP_URL}/admin/segnalazioni/${notice.ticketId}`, formalNote: false }),
  }))
}

export async function notifyResident(profileId: string | null, notice: TicketNotice) {
  if (!profileId) return
  await sendTicketEmails([profileId], () => ({
    subject: `${notice.heading}: segnalazione n. ${notice.number}, ${notice.title}`,
    html: emailTicket({ ...notice, actionUrl: `${APP_URL}/segnalazioni/${notice.ticketId}`, formalNote: true }),
  }))
}

/** "Residenza Magnolia · Unità 3", per email ed elenchi. Solo dopo un controllo di accesso. */
export async function ticketWhere(unitId: string | null): Promise<string> {
  if (!unitId) return 'Parti comuni'
  const { data, error } = await createServiceClient().from('units').select('label, residences(name)').eq('id', unitId).maybeSingle()
  if (error) console.error('[tickets] etichetta unità non leggibile', { unitId, error })
  const residence = normalizeEmbed<{ name: string }>(data?.residences)
  return [residence?.name, data?.label ? unitLabelWithPrefix(data.label as string) : null].filter(Boolean).join(' · ')
}

/** Nome di chi ha segnalato, per elenco e scheda. Solo dopo che la RLS ha mostrato le segnalazioni, e solo il nome. */
export async function residentNames(ticketIds: string[]): Promise<Record<string, string>> {
  if (ticketIds.length === 0) return {}
  const { data, error } = await createServiceClient().from('tickets').select('id, profiles!tickets_created_by_fkey(full_name)').in('id', ticketIds)
  if (error) {
    console.error('[tickets] nomi dei residenti non leggibili', { error })
    return {}
  }
  const names: Record<string, string> = {}
  for (const t of data ?? []) {
    const name = normalizeEmbed<{ full_name: string | null }>(t.profiles)?.full_name
    if (name) names[t.id as string] = name
  }
  return names
}
