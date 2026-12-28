'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { DEFAULT_SLOT, SlotFields } from '@/components/SlotFields'
import { sameSlot, slotLabel, type Slot } from '@/lib/ticket-visits'
import { answerVisit } from '../../actions'
import styles from '../../segnalazioni.module.css'

export function ChangeForm({ id, seen, today, who, current }: { id: string; seen: string; today: string; who: string; current: Slot | null }) {
  const router = useRouter()
  const [slot, setSlot] = useState<Slot>(current ?? DEFAULT_SLOT)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const same = current !== null && sameSlot(slot, current)
  const ready = !same && slot.data !== '' && slot.dalle !== '' && slot.alle > slot.dalle

  function send(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      try {
        const r = await answerVisit({ id, action: 'orario_alternativo', seen, slot })
        if (!r.ok) { setError(r.error); return }
        router.push(`/segnalazioni/${id}`)
      } catch (err) {
        console.error('[segnalazioni] cambio orario non inviato', err)
        setError('Non è partita. Controlla la connessione e riprova.')
      }
    })
  }

  return (
    <form onSubmit={send} noValidate className={styles.box}>
      <h2 className={styles.formTitle}>Quando puoi essere in casa?</h2>
      <SlotFields value={slot} onChange={s => { setSlot(s); setError(null) }} min={today} disabled={isPending} />
      {error && <p className={styles.error} role="alert" style={{ marginTop: 14 }}>{error}</p>}
      <button type="submit" className={styles.primary} style={{ marginTop: 18 }} disabled={isPending || !ready}>{isPending ? 'Invio…' : current ? 'Chiedi il cambio' : 'Invia la richiesta'}</button>
      <p className={styles.note} role="status">
        {same ? 'Scegli un giorno o un orario diverso da quello attuale.'
          : !ready ? (slot.data === '' ? 'Scegli il giorno.' : 'La fine viene dopo l’inizio.')
          : `Chiedi: ${slotLabel(slot)}. ${current ? 'La visita attuale resta valida' : 'Non è ancora confermato'} finché ${who} non conferma.`}
      </p>
    </form>
  )
}
