import { createServiceClient } from '@/lib/supabase/admin'
import { logActivityEvent } from '@/lib/activity-log'
import { classifyAssignmentWrite, UNIQUE_VIOLATION } from '@/lib/admin-assignment-outcome'
import type { UserRole } from '@/types/database'

export const TEMPORARY_ERROR = 'Errore temporaneo, riprova tra poco.'
export const ACTIVATION_ERROR = 'Errore temporaneo durante l\'attivazione, riprova tra poco.'
export const RESIDENCE_HAS_ADMIN = 'Questa residenza ha già un altro amministratore assegnato, quindi l\'invito non può essere completato. Contatta chi te l\'ha inviato.'
export const INVALID_INVITE = 'Questo invito non è più valido: potrebbe essere già stato usato o essere scaduto.'
export const FORBIDDEN_ROLE = 'Questo account ha già un ruolo di gestione su CasaZero e l\'invito non può cambiarlo. Accedi con un altro indirizzo email.'

export type AcceptContext = {
  inviteId: string
  unitId: string | null
  /** Dal DB (`invites.role`, enum `user_role`): è il ruolo che l'accettazione acquisisce. */
  role: UserRole
  builderId: string | null
  residenceId: string | null
  residenceName: string | null
  unitLabel: string | null
}

export type AcceptCheck =
  | { status: 'ok'; context: AcceptContext }
  | { status: 'invalid' }
  | { status: 'forbidden' }
  | { status: 'error' }

export async function checkInviteForUser(token: string, userId: string): Promise<AcceptCheck> {
  const admin = createServiceClient()

  const { data: invite, error: inviteError } = await admin
    .from('invites')
    .select('id, unit_id, residence_id, role, expires_at, units(label, residence_id, residences(name, builder_id)), residences(name, builder_id)')
    .eq('token', token.trim())
    .is('used_at', null)
    .maybeSingle()

  if (inviteError) {
    console.error('accept: errore lettura invito', inviteError)
    return { status: 'error' }
  }
  if (!invite || new Date(invite.expires_at) < new Date()) return { status: 'invalid' }

  // Nessuna UI crea inviti super_admin e un invito non deve mai dare staff di un
  // builder: un super_admin è creato solo a mano (SQL). Un invito super_admin può
  // esistere solo se forgiato (la RLS di invites non vincola `role`).
  if (invite.role === 'super_admin') {
    console.warn('accept: invito super_admin rifiutato', { inviteId: invite.id })
    return { status: 'invalid' }
  }

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .maybeSingle()

  if (profileError || !profile) {
    console.error('accept: errore lettura profilo', profileError ?? 'profilo assente')
    return { status: 'error' }
  }

  // Un invito può solo far salire un client: mai cambiare il ruolo di un account di gestione.
  if (profile.role !== 'client' && profile.role !== invite.role) return { status: 'forbidden' }

  const unitData = invite.units as unknown as {
    label: string
    residence_id: string
    residences: { name: string; builder_id: string } | null
  } | null
  const directResidence = invite.residences as unknown as { name: string; builder_id: string } | null

  // Con unit_id e residence_id entrambi presenti devono coincidere: sotto, builder e
  // residenza si risolvono dall'unità, e un invito forgiato con la residenza di un
  // builder e l'unità di un altro finirebbe nel secondo.
  if (unitData && invite.residence_id && unitData.residence_id !== invite.residence_id) {
    console.warn('accept: invito con unità e residenza incoerenti rifiutato', { inviteId: invite.id })
    return { status: 'invalid' }
  }

  return {
    status: 'ok',
    context: {
      inviteId: invite.id,
      unitId: invite.unit_id,
      role: invite.role,
      // L'invito amministratore non ha unità: il builder viene dalla residenza.
      builderId: unitData?.residences?.builder_id ?? directResidence?.builder_id ?? null,
      residenceId: unitData?.residence_id ?? invite.residence_id,
      residenceName: unitData?.residences?.name ?? directResidence?.name ?? null,
      unitLabel: unitData?.label ?? null,
    },
  }
}

// Ogni scrittura fallita si ferma prima di used_at: l'invito resta riutilizzabile per riprovare.
export async function activateInvite(context: AcceptContext, userId: string): Promise<{ error: string } | null> {
  const admin = createServiceClient()

  // Un account di gestione che ha già un builder lo tiene: un invito su una
  // residenza di un altro builder non lo sposta.
  let keepBuilder = false
  if (context.role === 'admin') {
    const { data: current, error: currentError } = await admin
      .from('profiles').select('builder_id').eq('id', userId).maybeSingle()
    if (currentError) {
      console.error('accept: errore lettura builder', currentError)
      return { error: ACTIVATION_ERROR }
    }
    keepBuilder = Boolean(current?.builder_id)
  }

  const { error: profileUpdateError } = await admin.from('profiles').update({
    role: context.role,
    ...(context.builderId && !keepBuilder ? { builder_id: context.builderId } : {}),
  }).eq('id', userId)

  if (profileUpdateError) {
    console.error('accept: errore aggiornamento profilo', profileUpdateError)
    return { error: ACTIVATION_ERROR }
  }

  if (context.unitId) {
    const { data: existing, error: existingError } = await admin
      .from('unit_members')
      .select('id')
      .eq('unit_id', context.unitId)
      .eq('profile_id', userId)
      .is('ended_at', null)
      .maybeSingle()

    if (existingError) {
      console.error('accept: errore lettura membership', existingError)
      return { error: ACTIVATION_ERROR }
    }

    if (!existing) {
      const { error: memberError } = await admin.from('unit_members').insert({
        unit_id: context.unitId,
        profile_id: userId,
        started_at: new Date().toISOString().split('T')[0],
        is_primary: true,
      })

      if (memberError) {
        console.error('accept: errore collegamento unità', memberError)
        return { error: ACTIVATION_ERROR }
      }
    }
  }

  if ((context.role === 'admin' || context.role === 'super_admin') && context.residenceId) {
    // Sul DB admin_assignments ha UNIQUE(residence_id): una residenza, un solo
    // admin. Si scrive con un INSERT e si guarda il codice dell'errore: un
    // upsert con onConflict su (profile_id, residence_id) non ha un vincolo
    // corrispondente e fallisce sempre con 42P10. Un invito non sostituisce mai
    // l'admin di una residenza (cambio admin = atto del super_admin).
    const { error: assignmentError } = await admin.from('admin_assignments').insert({
      profile_id: userId,
      residence_id: context.residenceId,
    })

    let existingProfileId: string | null = null
    if (assignmentError?.code === UNIQUE_VIOLATION) {
      const { data: holder, error: holderError } = await admin
        .from('admin_assignments')
        .select('profile_id')
        .eq('residence_id', context.residenceId)
        .maybeSingle()
      if (holderError) {
        console.error('accept: errore lettura assegnazione esistente', holderError)
        return { error: ACTIVATION_ERROR }
      }
      existingProfileId = (holder?.profile_id as string | undefined) ?? null
    }

    const outcome = classifyAssignmentWrite({
      errorCode: assignmentError ? (assignmentError.code ?? '') : null,
      existingProfileId,
      userId,
    })

    if (outcome === 'altro_admin') {
      console.warn('accept: residenza già assegnata a un altro admin, invito non completato', {
        inviteId: context.inviteId,
        residenceId: context.residenceId,
      })
      return { error: RESIDENCE_HAS_ADMIN }
    }
    if (outcome === 'tecnico') {
      console.error('accept: errore assegnazione residenza', assignmentError)
      return { error: ACTIVATION_ERROR }
    }
    // 'assegnata' e 'gia_assegnata' (stesso profilo: successo ripetibile) proseguono.
  }

  const { error: usedError } = await admin
    .from('invites')
    .update({ used_at: new Date().toISOString() })
    .eq('id', context.inviteId)

  if (usedError) {
    console.error('accept: errore chiusura invito', usedError)
    return { error: ACTIVATION_ERROR }
  }

  // Registro attività: UN solo evento per l'accettazione, dopo la chiusura
  // dell'invito (used_at) così la riga descrive un atto compiuto e non
  // ripetibile. Nessun admin_assegnato in questo percorso anche quando
  // l'invito è admin: l'assegnazione qui sopra è una conseguenza
  // dell'accettazione, non un atto separato del super_admin. Il ruolo
  // acquisito va nel payload; il token non ci va mai.
  //
  // Attore = chi accetta. `userId` arriva dalla sessione del chiamante
  // (accept/actions.ts, auth.getUser), mai da input. `actor_role` è il ruolo
  // appena scritto su profiles. Il nome viene letto ora e congelato: per gli
  // account creati con email senza metadata è null (handle_new_user legge
  // solo raw_user_meta_data.full_name), e la riga si scrive lo stesso.
  if (context.residenceId) {
    const { data: profile, error: nameError } = await admin
      .from('profiles')
      .select('full_name')
      .eq('id', userId)
      .maybeSingle()
    if (nameError) console.error('accept: errore lettura nome per il registro', { userId, nameError })

    await logActivityEvent(admin, {
      residenceId: context.residenceId,
      unitId: context.unitId,
      eventType: 'invito_accettato',
      actorId: userId,
      actorRole: context.role,
      actorName: profile?.full_name ?? null,
      payload: {
        invite_id: context.inviteId,
        role_acquired: context.role,
      },
    })
  } else {
    // Non dovrebbe accadere: invites ha CHECK (unit_id OR residence_id) e
    // residenceId viene risolto dall'unità. Senza residenza il registro non
    // ha scope; l'atto resta valido e viene solo segnalato.
    console.error('accept: invito senza residenza, evento non registrato', { inviteId: context.inviteId })
  }

  return null
}
