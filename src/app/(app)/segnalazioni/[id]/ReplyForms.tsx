'use client'

import { useState, useTransition } from 'react'
import { TICKET_MAX_TEXT } from '@/lib/tickets'
import { sendToHandler } from '../actions'
import { PhotoPicker, useTicketPhotos } from '../TicketPhotos'
import styles from '../segnalazioni.module.css'

function useSend(id: string, question?: string) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const photos = useTicketPhotos(setError)
  function send(cannot: boolean, onDone: () => void) {
    setError(null)
    startTransition(async () => {
      try {
        const sent = await photos.upload()
        if (!sent.ok) { setError(sent.error); return }
        const r = await sendToHandler({ id, text, photos: sent.paths, question, cannot })
        if (!r.ok) { setError(r.error); return }
        setText(''); photos.clear(); onDone()
      } catch (err) {
        console.error('[segnalazioni] risposta non inviata', err)
        setError('Non è partita. Controlla la connessione e riprova.')
      }
    })
  }
  return { text, setText, error, setError, isPending, photos, send, empty: !text.trim() && photos.photos.length === 0 }
}

/** Una domanda alla volta: si risponde qui sotto, non in una chat. */
export function QuestionCard({ id, question, by }: { id: string; question: string; by: string }) {
  const f = useSend(id, question)
  return (
    <form className={styles.ask} aria-label="Domanda" onSubmit={e => { e.preventDefault(); f.send(false, () => {}) }}>
      <p className={styles.askLabel}>{by} ti ha fatto una domanda</p>
      <h2 className={styles.question}>{question}</h2>
      <PhotoPicker state={f.photos} disabled={f.isPending} />
      <label className={styles.label} htmlFor="risposta" style={{ marginTop: 16 }}>Oppure scrivi</label>
      <textarea id="risposta" className={styles.text} style={{ minHeight: 84 }} maxLength={TICKET_MAX_TEXT} value={f.text} onChange={e => f.setText(e.target.value)} />
      {f.error && <p className={styles.error} role="alert">{f.error}</p>}
      <div className={styles.askRow}>
        <button type="submit" className={styles.primary} disabled={f.isPending || f.photos.preparing || f.empty}>{f.isPending ? 'Invio…' : 'Rispondi'}</button>
        <button type="button" className={styles.secondary} disabled={f.isPending || f.photos.preparing} onClick={() => f.send(true, () => {})}>Non riesco a farlo</button>
      </div>
    </form>
  )
}

export function UpdateForm({ id, hasVisit, who }: { id: string; hasVisit: boolean; who: string }) {
  const f = useSend(id)
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState(false)
  if (!open) {
    return (
      <section id="aggiorna" className={styles.box} aria-label="Aggiornamento">
        {sent && <p className={styles.sent} role="status">Aggiornamento inviato. {who} lo trova in questa segnalazione.</p>}
        <p className={styles.boxTitle}>È cambiato qualcosa, o vuoi correggere?</p>
        <p>Quello che hai inviato resta scritto: per correggerlo aggiungi un aggiornamento.</p>
        <button type="button" className={styles.secondary} style={{ marginTop: 12 }} onClick={() => { setOpen(true); setSent(false) }}>Aggiungi un aggiornamento</button>
      </section>
    )
  }
  return (
    <form id="aggiorna" className={styles.box} aria-label="Aggiornamento" onSubmit={e => { e.preventDefault(); f.send(false, () => { setOpen(false); setSent(true) }) }}>
      <label className={styles.boxTitle} htmlFor="aggiornamento">Cosa è cambiato?</label>
      <textarea id="aggiornamento" autoFocus className={styles.text} style={{ minHeight: 88 }} maxLength={TICKET_MAX_TEXT} value={f.text} onChange={e => f.setText(e.target.value)} />
      {hasVisit && <p className={styles.note} style={{ margin: '8px 0 0' }}>La visita resta fissata.</p>}
      <PhotoPicker state={f.photos} disabled={f.isPending} />
      {f.error && <p className={styles.error} role="alert">{f.error}</p>}
      <div className={styles.askRow}>
        <button type="submit" className={styles.primary} disabled={f.isPending || f.photos.preparing || f.empty}>{f.isPending ? 'Invio…' : 'Invia'}</button>
        <button type="button" className={styles.secondary} disabled={f.isPending} onClick={() => { setOpen(false); f.setError(null) }}>Annulla</button>
      </div>
    </form>
  )
}
