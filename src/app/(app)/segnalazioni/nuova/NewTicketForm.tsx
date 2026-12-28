'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { COMMON_SPOT, TICKET_MAX_SPOT_DETAIL, TICKET_MAX_TEXT, TICKET_SPOTS, parseTicketDraft } from '@/lib/tickets'
import { createTicket } from '../actions'
import { PhotoPicker, useTicketPhotos } from '../TicketPhotos'
import styles from '../segnalazioni.module.css'

export function NewTicketForm() {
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
    <form onSubmit={submit} noValidate>
      <div className={styles.field}>
        <label className="sr-only" htmlFor="descrizione">Cosa succede</label>
        <textarea
          id="descrizione" className={styles.text} value={description} maxLength={TICKET_MAX_TEXT}
          onChange={e => setDescription(e.target.value)} placeholder="Per esempio: perde il lavandino"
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
        {spot && (
          <div className={styles.detail}>
            <label className={styles.label} htmlFor="punto">Dove di preciso? <span className={styles.hint}>Facoltativo</span></label>
            <input id="punto" className={styles.input} value={detail} maxLength={TICKET_MAX_SPOT_DETAIL} onChange={e => setDetail(e.target.value)}
              placeholder={spot === COMMON_SPOT ? 'Per esempio: garage, ascensore' : 'Per esempio: vicino alla doccia'} />
          </div>
        )}
      </fieldset>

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
