import type { SupabaseClient } from '@supabase/supabase-js'
import type { TicketHandler } from '@/lib/tickets'

/** Chi segue, con le parole per il residente. Della ditta che viene non si fa mai il nome. */
export async function handlerWords(supabase: SupabaseClient, builderId: string | null, handler: TicketHandler): Promise<{ who: string; inline: string; comes: string }> {
  if (handler === 'amministratore') return { who: 'L’amministratore', inline: 'l’amministratore', comes: 'Viene un tecnico incaricato dall’amministratore.' }
  const { data, error } = builderId
    ? await supabase.from('builders').select('name').eq('id', builderId).maybeSingle()
    : { data: null, error: null }
  if (error) console.error('[segnalazioni] nome dell’impresa non leggibile', { builderId, error })
  const name = data?.name as string | undefined
  return { who: name ?? 'L’impresa', inline: name ?? 'l’impresa', comes: name ? `Viene un tecnico incaricato da ${name}.` : 'Viene un tecnico incaricato dall’impresa.' }
}
