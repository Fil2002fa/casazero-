'use client'

import { useEffect, useRef, useState } from 'react'
import { Camera, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { compressPhoto } from '@/lib/compress-photo'
import { TICKET_BUCKET, TICKET_MAX_PHOTOS, TICKET_MAX_PHOTO_BYTES } from '@/lib/tickets'
import { createTicketPhotoUrls } from './actions'
import styles from './segnalazioni.module.css'

type Photo = { blob: Blob; url: string }

/** Foto pronte da inviare: compresse nel browser, caricate solo quando si invia. */
export function useTicketPhotos(onError: (message: string | null) => void) {
  const [photos, setPhotos] = useState<Photo[]>([])
  const [preparing, setPreparing] = useState(false)
  const ref = useRef<Photo[]>([])
  ref.current = photos
  useEffect(() => () => { for (const p of ref.current) URL.revokeObjectURL(p.url) }, [])

  async function add(files: FileList | null) {
    if (!files || files.length === 0) return
    onError(null)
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
    if (bad > 0) onError(bad === 1 ? 'Una foto non si legge. Provane un’altra.' : `${bad} foto non si leggono. Provane altre.`)
    else if (files.length > room) onError(`Puoi aggiungere al massimo ${TICKET_MAX_PHOTOS} foto.`)
  }

  function remove(i: number) {
    URL.revokeObjectURL(photos[i].url)
    setPhotos(photos.filter((_, n) => n !== i))
  }

  /** I percorsi da passare alla server action, oppure l'errore da mostrare. */
  async function upload(): Promise<{ ok: true; paths: string[] } | { ok: false; error: string }> {
    if (photos.length === 0) return { ok: true, paths: [] }
    const signed = await createTicketPhotoUrls(photos.length)
    if (!signed.ok) return signed
    const storage = createClient().storage.from(TICKET_BUCKET)
    for (const [i, up] of signed.uploads.entries()) {
      const { error } = await storage.uploadToSignedUrl(up.path, up.token, photos[i].blob, { contentType: 'image/jpeg' })
      if (error) {
        console.error('[segnalazioni] caricamento foto fallito', error)
        return { ok: false, error: 'Una foto non è partita. Controlla la connessione e riprova: quello che hai scritto è ancora qui.' }
      }
    }
    return { ok: true, paths: signed.uploads.map(u => u.path) }
  }

  function clear() {
    for (const p of photos) URL.revokeObjectURL(p.url)
    setPhotos([])
  }

  return { photos, preparing, add, remove, upload, clear }
}

export function PhotoPicker({ state, disabled }: { state: ReturnType<typeof useTicketPhotos>; disabled: boolean }) {
  return (
    <div className={styles.photos}>
      {state.photos.map((p, i) => (
        <div key={p.url} className={styles.photo}>
          {/* eslint-disable-next-line @next/next/no-img-element -- anteprima locale, blob: */}
          <img src={p.url} alt={`Foto ${i + 1}`} />
          <button type="button" className={styles.remove} onClick={() => state.remove(i)} aria-label={`Togli la foto ${i + 1}`} disabled={disabled}>
            <span><X size={15} aria-hidden="true" /></span>
          </button>
        </div>
      ))}
      {state.photos.length < TICKET_MAX_PHOTOS && (
        <label className={styles.addPhoto}>
          <Camera size={22} strokeWidth={1.7} aria-hidden="true" />
          {state.preparing ? 'Un attimo…' : 'Aggiungi foto'}
          <input
            type="file" accept="image/*" multiple disabled={state.preparing || disabled} aria-label="Aggiungi foto"
            onChange={e => { void state.add(e.target.files); e.target.value = '' }}
          />
        </label>
      )}
    </div>
  )
}

/** Foto già inviate: indirizzi firmati a tempo, si aprono a parte. */
export function SentPhotos({ urls }: { urls: string[] }) {
  if (urls.length === 0) return null
  return (
    <div className={styles.photos}>
      {urls.map((url, i) => (
        <a key={url} href={url} target="_blank" rel="noreferrer" className={styles.photo} aria-label={`Apri la foto ${i + 1}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- indirizzo firmato a tempo, non ottimizzabile */}
          <img src={url} alt="" loading="lazy" />
        </a>
      ))}
    </div>
  )
}
