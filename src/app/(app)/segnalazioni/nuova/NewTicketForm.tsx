'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { COMMON_SPOT, TICKET_MAX_SPOT_DETAIL, TICKET_MAX_TEXT, TICKET_SPOTS, parseTicketDraft } from '@/lib/tickets'
import { createTicket } from '../actions'
import { PhotoPicker, useTicketPhotos } from '../TicketPhotos'
import styles from '../segnalazioni.module.css'

type Draft = { spot: string | null; detail: string; description: string; photos: number }

/**
 * Quello che si sta scrivendo resta in questa scheda del browser finché non si invia:
 * si può uscire, guardare altro e tornare. Le foto no, vanno aggiunte di nuovo.
 * Dove l'archivio del browser è spento il modulo funziona lo stesso, senza bozza.
 */
const draftKey = (userId: string) => `segnalazione:${userId}`
function readDraft(userId: string): Draft | null {
  try { return JSON.parse(sessionStorage.getItem(draftKey(userId)) ?? 'null') } catch { return null }
}
function writeDraft(userId: string, draft: Draft | null) {
  try {
    if (draft) sessionStorage.setItem(draftKey(userId), JSON.stringify(draft))
    else sessionStorage.removeItem(draftKey(userId))
  } catch { /* archivio spento o pieno: si continua senza bozza */ }
}

export function NewTicketForm({ userId }: { userId: string }) {
  const router = useRouter()
  const [spot, setSpot] = useState<string | null>(null)
  const [detail, setDetail] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const photos = useTicketPhotos(setError)
  const errorRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ block: 'center' }) }, [error])

  const [restored, setRestored] = useState<Draft | null>(null)
  const loaded = useRef(false)
  const sentRef = useRef(false)
  useEffect(() => {
    const d = readDraft(userId)
    if (d) { setSpot(d.spot); setDetail(d.detail); setDescription(d.description); setRestored(d) }
    loaded.current = true
  }, [userId])
  const photoCount = photos.photos.length
  useEffect(() => {
    // Il primo giro ha ancora i campi vuoti: scriverebbe sopra la bozza appena letta.
    if (!loaded.current || sentRef.current) return
    if (!spot && !detail && !description && photoCount === 0) return
    writeDraft(userId, { spot, detail, description, photos: photoCount })
  }, [userId, spot, detail, description, photoCount])

  function startOver() {
    setSpot(null); setDetail(''); setDescription(''); setRestored(null); setError(null); photos.clear()
    writeDraft(userId, null)
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const parsed = parseTicketDraft({ spot, detail, description })
    if (!parsed.ok) { setError(parsed.error); return }
    startTransition(async () => {
      try {
        if (photos.photos.length > 0) setProgress('Carico le foto…')
        const sent = await photos.upload()
        if (!sent.ok) { setError(sent.error); return }
        setProgress('Invio…')
        const result = await createTicket({ spot, detail, description, photos: sent.paths })
        if (!result.ok) { setError(result.error); return }
        sentRef.current = true
        writeDraft(userId, null)
        router.replace(`/segnalazioni/${result.id}?inviata=1`)
      } catch (err) {
        console.error('[segnalazioni] invio fallito', err)
        setError('Non è partita. Controlla la connessione e riprova. Se la connessione va, forse devi rientrare: copia il testo e ricarica la pagina.')
      } finally {
        setProgress(null)
      }
    })
  }

  return (
    <form onSubmit={submit} noValidate className={styles.newForm}>
      {restored && (
        <p className={styles.restored} role="status">
          <span>Abbiamo tenuto quello che avevi scritto.{restored.photos > 0 && ' Le foto vanno aggiunte di nuovo.'}</span>
          <button type="button" onClick={startOver} disabled={isPending}>Ricomincia</button>
        </p>
      )}
      <div className={styles.field}>
        <label className={styles.label} htmlFor="descrizione">Descrivi il problema</label>
        <textarea
          id="descrizione" className={styles.text} value={description} maxLength={TICKET_MAX_TEXT}
          onChange={e => setDescription(e.target.value)} placeholder="Per esempio: il lavandino perde sotto, da ieri sera"
        />
      </div>

      <fieldset className={styles.field}>
        <legend className={styles.label}>Dove?</legend>
        <div className={styles.choices}>
          {TICKET_SPOTS.map(p => (
            <label key={p} className={styles.choice}>
              <input type="radio" name="spot" checked={spot === p} onChange={() => setSpot(p)} />
              <span>{p}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="punto">Dove di preciso? <span className={styles.hint}>Facoltativo</span></label>
        <textarea id="punto" rows={2} className={`${styles.text} ${styles.short}`} value={detail} maxLength={TICKET_MAX_SPOT_DETAIL} onChange={e => setDetail(e.target.value)}
          placeholder={spot === COMMON_SPOT ? 'Per esempio: garage, vicino al posto 12' : 'Per esempio: la finestra a destra del letto'} />
      </div>

      <div className={styles.field}>
        <p className={styles.label}>Foto <span className={styles.hint}>Facoltative</span></p>
        <PhotoPicker state={photos} disabled={isPending} />
      </div>

      {error && <p ref={errorRef} className={styles.error} role="alert">{error}</p>}
      <button type="submit" className={styles.primary} disabled={isPending || photos.preparing}>{progress ?? 'Invia segnalazione'}</button>
      <p className={styles.note}>Resta scritta con data e ora. Non sostituisce le comunicazioni formali previste dalla legge o dal contratto.</p>
    </form>
  )
}
