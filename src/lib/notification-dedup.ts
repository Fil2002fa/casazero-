// Registra la notifica prima dell'invio. Restituisce false se la stessa chiave
// esiste già (altro run, stesso avviso): in quel caso l'email non va mandata.
// Se la colonna dedup_key non c'è ancora (migrazione 060 non applicata) si
// registra senza chiave, come prima.
type InsertResult = { error: { code?: string } | null }
type Client = { from: (table: string) => { insert: (row: Record<string, unknown>) => PromiseLike<InsertResult> } }

export async function claimNotification(
  supabase: Client, row: Record<string, unknown>, dedupKey: string,
): Promise<boolean> {
  const { error } = await supabase.from('notifications').insert({ ...row, dedup_key: dedupKey })
  if (!error) return true
  if (error.code === '23505') return false
  if (error.code === 'PGRST204' || error.code === '42703') {
    await supabase.from('notifications').insert(row)
    return true
  }
  console.error('[notifiche] registrazione fallita', error)
  return true
}
