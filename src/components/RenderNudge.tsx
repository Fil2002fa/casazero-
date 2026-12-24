'use client'

import { useEffect, useReducer } from 'react'

/** Attese dopo la fine di una richiesta, in ms: coprono anche un disegno lento. */
const DELAYS = [80, 300, 900, 2500]

/**
 * Nella build di produzione, circa una volta su dieci, il risultato di una server
 * action o di router.refresh() arriva ma React non ridisegna: il dato è salvato e
 * il pulsante resta su "Invio…" finché non succede altro nella pagina. È un
 * segnale perso dentro React/Next, in sviluppo non si vede.
 * Qui, quando finisce una richiesta di rete, partono pochi aggiornamenti vuoti
 * che fanno riprendere il lavoro sospeso. Vale per tutta l'app: i moduli usano
 * il normale useTransition. Da togliere quando un aggiornamento di Next lo risolve.
 */
export default function RenderNudge() {
  const [, nudge] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (typeof PerformanceObserver === 'undefined') return
    let timers: ReturnType<typeof setTimeout>[] = []
    const observer = new PerformanceObserver(list => {
      const relevant = (list.getEntries() as PerformanceResourceTiming[]).some(e => e.initiatorType === 'fetch' || e.initiatorType === 'script')
      if (!relevant) return
      timers.forEach(clearTimeout)
      timers = DELAYS.map(ms => setTimeout(nudge, ms))
    })
    observer.observe({ type: 'resource' })
    return () => { observer.disconnect(); timers.forEach(clearTimeout) }
  }, [])
  return null
}
