'use server'

import { revalidatePath } from 'next/cache'
import { allowsResidentEmail } from '@/lib/resident-email-preferences'
import { createClient } from '@/lib/supabase/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { sendEmail, emailN3StatusChanged } from '@/lib/notifications'

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

export async function takeChargeN3(
  itemId: string
): Promise<{ error?: string; success?: boolean }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Non autenticato' }

  const { data: profile } = await supabase
    .from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin') return { error: 'Azione non consentita' }

  const { data: item } = await supabase
    .from('maintenance_items').select('residence_id').eq('id', itemId).single()
  if (!item) return { error: 'Manutenzione non trovata' }

  const { data: assignment } = await supabase
    .from('admin_assignments')
    .select('id')
    .eq('profile_id', user.id)
    .eq('residence_id', item.residence_id)
    .maybeSingle()
  if (!assignment) return { error: 'Azione non consentita' }

  const { error } = await supabase
    .from('maintenance_items')
    .update({ status: 'in_corso' })
    .eq('id', itemId)

  if (error) return { error: error.message }

  revalidatePath('/admin/manutenzioni')
  revalidatePath(`/admin/manutenzioni/${itemId}`)
  revalidatePath(`/manutenzioni/${itemId}`)
  return { success: true }
}

export async function completeN3(
  formData: FormData
): Promise<{ error?: string; success?: boolean; attachmentFailed?: boolean }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Non autenticato' }

  const { data: profile } = await supabase
    .from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin') return { error: 'Azione non consentita' }

  const itemId          = formData.get('itemId') as string
  const formResidenceId = (formData.get('residenceId') as string) || null
  const completedAt     = formData.get('completedAt') as string
  const notes           = (formData.get('notes') as string) || null
  const performedByName = (formData.get('performedByName') as string) || null
  const file            = formData.get('verbale') as File | null

  if (!itemId || !completedAt) return { error: 'Dati obbligatori mancanti' }

  // Deriva residence e title dall'item lato server (non dal formData)
  const { data: item } = await supabase
    .from('maintenance_items')
    .select('residence_id, maintenance_templates(title)')
    .eq('id', itemId)
    .single()
  if (!item) return { error: 'Manutenzione non trovata' }

  const residenceId = item.residence_id

  if (formResidenceId && formResidenceId !== residenceId) {
    return { error: 'Azione non consentita' }
  }

  const { data: assignment } = await supabase
    .from('admin_assignments')
    .select('id')
    .eq('profile_id', user.id)
    .eq('residence_id', residenceId)
    .maybeSingle()
  if (!assignment) return { error: 'Azione non consentita' }

  const { data: completion, error } = await supabase
    .from('completions')
    .insert({
      item_id: itemId,
      residence_id: residenceId,
      completed_at: completedAt,
      performed_by_profile_id: user.id,
      performed_by_name: performedByName,
      notes,
    })
    .select('id')
    .single()

  if (error || !completion) return { error: error?.message ?? 'Errore nel salvataggio' }

  // Upload verbale opzionale. Il completamento è già nel fascicolo e non si
  // ritira: se il file non arriva lo si dice, mai in silenzio.
  let attachmentFailed = false
  if (file && file.size > 0) {
    const ext = file.name.split('.').pop() ?? 'bin'
    const storagePath = `${completion.id}/${Date.now()}.${ext}`
    const arrayBuffer = await file.arrayBuffer()

    const { error: uploadError } = await supabase.storage
      .from('attachments')
      .upload(storagePath, arrayBuffer, { contentType: file.type })

    if (uploadError) {
      attachmentFailed = true
      console.error('completeN3: upload verbale fallito', { completionId: completion.id, uploadError })
    } else {
      const { error: attachmentError } = await supabase.from('attachments').insert({
        completion_id: completion.id,
        storage_path:  storagePath,
        file_name:     file.name,
        file_size:     file.size,
        mime_type:     file.type,
      })
      if (attachmentError) {
        attachmentFailed = true
        console.error('completeN3: riga allegato non scritta', { completionId: completion.id, storagePath, attachmentError })
      }
    }
  }

  const title = (item.maintenance_templates as { title?: string } | null)?.title
    ?? 'Manutenzione condominiale'
  notifyResidents(residenceId, itemId, title).catch(console.error)

  revalidatePath('/admin/manutenzioni')
  revalidatePath(`/admin/manutenzioni/${itemId}`)
  revalidatePath('/manutenzioni')
  return { success: true, attachmentFailed }
}

async function notifyResidents(residenceId: string, itemId: string, title: string) {
  const admin = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const { data: residence } = await admin
    .from('residences')
    .select('name')
    .eq('id', residenceId)
    .single()

  const { data: members } = await admin
    .from('unit_members')
    .select('profile_id, units!inner(residence_id)')
    .eq('units.residence_id', residenceId)
    .is('ended_at', null)

  for (const m of members ?? []) {
    if (!await allowsResidentEmail(admin, m.profile_id, 'email_n3_status')) continue
    await admin.from('notifications').insert({
      profile_id: m.profile_id,
      type: 'n3_status_changed',
      payload: { item_id: itemId, title, new_status: 'completata' },
      channel: 'email',
      status: 'pending',
    })
    const { data: authUser } = await admin.auth.admin.getUserById(m.profile_id)
    const email = authUser?.user?.email
    if (email) {
      await sendEmail({
        to: email,
        subject: `Manutenzione condominiale completata: "${title}"`,
        html: emailN3StatusChanged(title, 'Completata', residence?.name ?? 'la tua residenza', APP_URL),
      })
    }
  }
}
