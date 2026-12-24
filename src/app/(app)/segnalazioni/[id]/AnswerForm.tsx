'use client'

import { useState } from 'react'
import { TICKET_MAX_TEXT } from '@/lib/tickets'
import { useSafeTransition } from '@/lib/use-safe-transition'
import { answerTicket } from '../actions'
import styles from '../segnalazioni.module.css'

export function AnswerForm({ id, reply }: { id: string; reply: string | null }) {
  const [reopening, setReopening] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useSafeTransition()

  function answer(solved: boolean) {
    setError(null)
    startTransition(async () => {
      try {
        const result = await answerTicket({ id, solved, note })
        if (!result.ok) setError(result.error)
      } catch (err) {
        console.error('[segnalazioni] risposta non inviata', err)
        setError('Non è partita. Controlla la connessione e riprova.')
      }
    })
  }

  return (
    <section className={styles.ask} aria-label="Conferma">
      <h2>È tutto a posto?</h2>
      {reply && <p>{reply}</p>}
      {reopening && (
        <div className={styles.field} style={{ marginBottom: 12 }}>
          <label className={styles.label} htmlFor="ancora">Cosa non va ancora</label>
          <textarea id="ancora" autoFocus className={styles.text} style={{ minHeight: 88 }} maxLength={TICKET_MAX_TEXT} value={note} onChange={e => setNote(e.target.value)} />
        </div>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.askRow}>
        {reopening ? (
          <>
            <button type="button" className={styles.secondary} onClick={() => { setReopening(false); setError(null) }} disabled={isPending}>Annulla</button>
            <button type="button" className={styles.primary} onClick={() => answer(false)} disabled={isPending}>{isPending ? 'Invio…' : 'Riapri'}</button>
          </>
        ) : (
          <>
            <button type="button" className={styles.secondary} onClick={() => setReopening(true)} disabled={isPending}>No, c’è ancora</button>
            <button type="button" className={styles.primary} onClick={() => answer(true)} disabled={isPending}>{isPending ? 'Invio…' : 'Sì, risolto'}</button>
          </>
        )}
      </div>
    </section>
  )
}
