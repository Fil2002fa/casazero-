'use client'

import { useEffect, useReducer, useTransition } from 'react'

/**
 * useTransition che non resta appeso. Nella build di produzione, circa una volta
 * su dieci, il risultato di una server action o di una navigazione arriva ma React
 * non ridisegna: il dato è salvato e il pulsante resta su "Invio…" finché non
 * succede qualcos'altro sulla pagina. Qui, finché si aspetta, un aggiornamento
 * vuoto ogni 300 ms fa riprendere il lavoro. In sviluppo il blocco non si vede.
 */
export function useSafeTransition(): ReturnType<typeof useTransition> {
  const [isPending, startTransition] = useTransition()
  const [, nudge] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!isPending) return
    const timer = setInterval(nudge, 300)
    return () => clearInterval(timer)
  }, [isPending])
  return [isPending, startTransition]
}
