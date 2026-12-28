'use client'

import { useSyncExternalStore } from 'react'

const QUERY = '(min-width: 1024px)'
const subscribe = (onChange: () => void) => {
  const mq = window.matchMedia(QUERY)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

/**
 * Da 1024px in su, lo stesso confine dei menu. Sul server e al primo disegno vale false:
 * serve per il comportamento (cosa apre un clic), l'aspetto lo decide il CSS.
 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false)
}
