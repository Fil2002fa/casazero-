'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Camera, TriangleAlert, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { compressPhoto } from '@/lib/compress-photo'
import {
  TICKET_BUCKET, TICKET_MAX_PHOTOS, TICKET_MAX_PHOTO_BYTES, TICKET_MAX_TEXT, TICKET_PLACES, TICKET_SCOPE_LABELS,
  parseTicketDraft, type TicketScope,
} from '@/lib/tickets'
import { useSafeTransition } from '@/lib/use-safe-transition'
import { createTicket, createTicketPhotoUrls } from '../actions'
import styles from '../segnalazioni.module.css'

type Photo = { blob: Blob; url: string }

export function NewTicketForm() {
  const router = useRouter()
  const [scope, setScope] = useState<TicketScope>('appartamento')
  const [place, setPlace] = useState<string | null>(null)
  const [description, setDescription] = useState('')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [isPending, startTransition] = useSafeTransition()
  const errorRef = useRef<HTMLParagraphElement>(null)
  const photosRef = useRef<Photo[]>([])
  photosRef.current = photos

  useEffect(() => () => { for (const p of photosRef.current) URL.revokeObjectURL(p.url) }, [])
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ block: 'center' }) }, [error])

  async function addPhotos(files: FileList | null) {
    if (!files || files.length === 0) return
    setError(null)
    setPreparing(true)
    const room = TICKET_MAX_PHOTOS - photos.length
    const added: Photo[] = []
    let bad = 0
    for (const file of Array.from(files).slice(0, room)) {
      const blob = await compressPhoto(file)
      if (!blob || blob.size > TICKET_MAX_PHOTO_BYTES) bad++
      else added.push({ blob, url: URL.createObjectURL(blob) })
    }
    setPhotos(prev => [...prev, ...added])
    setPreparing(false)
    if (bad > 0) setError(bad === 1 ? 'Una foto non si legge. Provane un’altra.' : `${bad} foto non si leggono. Provane altre.`)
    else if (files.length > room) setError(`Puoi aggiungere al massimo ${TICKET_MAX_PHOTOS} foto.`)
  }

  function removePhoto(i: number) {
    URL.revokeObjectURL(photos[i].url)
    setPhotos(photos.filter((_, n) => n !== i))
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const parsed = parseTicketDraft({ scope, place, description })
    if (!parsed.ok) { setError(parsed.error); return }
    startTransition(async () => {
      try {
        const paths: string[] = []
        if (photos.length > 0) {
          setProgress('Carico le foto…')
          const signed = await createTicketPhotoUrls(photos.length)
          if (!signed.ok) { setError(signed.error); return }
          const storage = createClient().storage.from(TICKET_BUCKET)
          for (const [i, up] of signed.uploads.entries()) {
            const { error: uploadError } = await storage.uploadToSignedUrl(up.path, up.token, photos[i].blob, { contentType: 'image/jpeg' })
            if (uploadError) {
              console.error('[segnalazioni] caricamento foto fallito', uploadError)
              setError('Una foto non è partita. Controlla la connessione e riprova: quello che hai scritto è ancora qui.')
              return
            }
            paths.push(up.path)
          }
        }
        setProgress('Invio…')
        const result = await createTicket({ ...parsed.draft, photos: paths })
        if (!result.ok) { setError(result.error); return }
        router.replace(`/segnalazioni/${result.id}?inviata=1`)
      } catch (err) {
        console.error('[segnalazioni] invio fallito', err)
        setError('Non è partita. Controlla la connessione e riprova: quello che hai scritto è ancora qui.')
      } finally {
        setProgress(null)
      }
    })
  }

  return (
    <form onSubmit={submit} noValidate>
      <div className={styles.alert} role="note">
        <TriangleAlert size={17} aria-hidden="true" />
        <span>Odore di gas, fumo o pericolo per qualcuno? Esci e chiama subito il <a href="tel:112">112</a>. Questa pagina non è letta in tempo reale.</span>
      </div>

      <fieldset className={styles.field}>
        <legend className={styles.label}>Dove si trova</legend>
        <div className={styles.choices}>
          {(Object.keys(TICKET_SCOPE_LABELS) as TicketScope[]).map(s => (
            <label key={s} className={styles.choice}>
              <input type="radio" name="scope" checked={scope === s} onChange={() => { setScope(s); setPlace(null) }} />
              <span>{TICKET_SCOPE_LABELS[s]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.field}>
        <legend className={styles.label}>{scope === 'appartamento' ? 'In quale stanza' : 'In quale zona'}</legend>
        <div className={styles.choices}>
          {TICKET_PLACES[scope].map(p => (
            <label key={p} className={styles.choice}>
              <input type="radio" name="place" checked={place === p} onChange={() => setPlace(p)} />
              <span>{p}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="descrizione">Cosa vedi o senti</label>
        <textarea
          id="descrizione" className={styles.text} value={description} maxLength={TICKET_MAX_TEXT}
          onChange={e => setDescription(e.target.value)}
          placeholder="Per esempio: da ieri c’è una macchia di umidità vicino alla doccia, e si allarga."
        />
      </div>

      <div className={styles.field}>
        <p className={styles.label}>Foto <span className={styles.hint}>(facoltative, massimo {TICKET_MAX_PHOTOS})</span></p>
        <div className={styles.photos}>
          {photos.map((p, i) => (
            <div key={p.url} className={styles.photo}>
              {/* eslint-disable-next-line @next/next/no-img-element -- anteprima locale, blob: */}
              <img src={p.url} alt={`Foto ${i + 1}`} />
              <button type="button" className={styles.remove} onClick={() => removePhoto(i)} aria-label={`Togli la foto ${i + 1}`} disabled={isPending}>
                <span><X size={15} aria-hidden="true" /></span>
              </button>
            </div>
          ))}
          {photos.length < TICKET_MAX_PHOTOS && (
            <label className={styles.addPhoto}>
              <Camera size={22} strokeWidth={1.7} aria-hidden="true" />
              {preparing ? 'Un attimo…' : 'Aggiungi foto'}
              <input
                type="file" accept="image/*" multiple disabled={preparing || isPending} aria-label="Aggiungi foto"
                onChange={e => { void addPhotos(e.target.files); e.target.value = '' }}
              />
            </label>
          )}
        </div>
        <p className={styles.note}>Le vede solo chi segue il problema. Evita volti e documenti.</p>
      </div>

      {error && <p ref={errorRef} className={styles.error} role="alert">{error}</p>}
      <button type="submit" className={styles.primary} disabled={isPending || preparing}>{progress ?? 'Invia la segnalazione'}</button>
      <p className={styles.note}>Resta scritta con data e ora. Non sostituisce le comunicazioni formali previste dalla legge o dal contratto.</p>
    </form>
  )
}
