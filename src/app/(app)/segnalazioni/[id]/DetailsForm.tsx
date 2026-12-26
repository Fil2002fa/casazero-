'use client'

import { useState, useTransition } from 'react'
import { TICKET_MAX_TEXT } from '@/lib/tickets'
import { addTicketDetails } from '../actions'
import styles from '../segnalazioni.module.css'

export function DetailsForm({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [isPending, startTransition] = useTransition()

  function send(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      try {
        const r = await addTicketDetails({ id, text })
        if (!r.ok) { setError(r.error); return }
        setText(''); setOpen(false); setSent(true)
      } catch (err) {
        console.error('[segnalazioni] dettagli non inviati', err)
        setError('Non è partita. Controlla la connessione e riprova.')
      }
    })
  }

  if (!open) {
    return (
      <>
        <button type="button" className={styles.secondary} onClick={() => { setOpen(true); setSent(false) }}>Rispondi o aggiungi dettagli</button>
        {sent && <p className={styles.note} role="status">Inviato.</p>}
      </>
    )
  }
  return (
    <form onSubmit={send}>
      <label className={styles.label} htmlFor="dettagli">Cosa vuoi scrivere</label>
      <textarea id="dettagli" autoFocus className={styles.text} style={{ minHeight: 88, marginBottom: 12 }} maxLength={TICKET_MAX_TEXT} value={text} onChange={e => setText(e.target.value)} />
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.askRow}>
        <button type="button" className={styles.secondary} disabled={isPending} onClick={() => { setOpen(false); setError(null) }}>Annulla</button>
        <button type="submit" className={styles.primary} disabled={isPending}>{isPending ? 'Invio…' : 'Invia'}</button>
      </div>
    </form>
  )
}
