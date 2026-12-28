'use client'

import { useEffect, useId, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { readHour, stepHour, type Slot } from '@/lib/ticket-visits'
import styles from './SlotFields.module.css'

export const DEFAULT_SLOT: Slot = { data: '', dalle: '09:00', alle: '11:00' }

const minutes = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5))

/**
 * L'ora scritta sempre in 24 ore. Il campo del browser segue la lingua del
 * computer e su alcuni mostra AM e PM. Accetta 9, 930, 18.30, 18:30.
 */
function HourInput({ id, value, onChange, disabled }: { id: string; value: string; onChange: (h: string) => void; disabled?: boolean }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return (
    <input id={id} type="text" inputMode="numeric" autoComplete="off" maxLength={5} className={styles.time} disabled={disabled} value={draft}
      onChange={e => { setDraft(e.target.value); if (/^\d{2}:\d{2}$/.test(e.target.value)) onChange(readHour(e.target.value) ?? value) }}
      onBlur={() => { const h = readHour(draft); setDraft(h ?? value); if (h && h !== value) onChange(h) }} />
  )
}

/** Giorno e fascia, con lo stesso aspetto per chi abita e per l'impresa. Le ore si scrivono o si spostano di mezz'ora. */
export function SlotFields({ value: s, onChange, min, disabled }: { value: Slot; onChange: (s: Slot) => void; min: string; disabled?: boolean }) {
  const id = useId()
  // Spostando l'inizio la fascia resta lunga uguale, così la fine non finisce mai prima.
  function moveStart(by: 30 | -30) {
    const dalle = stepHour(s.dalle, by)
    const moved = s.dalle ? minutes(dalle) - minutes(s.dalle) : 0
    onChange({ ...s, dalle, alle: moved === 0 ? s.alle : stepHour(s.alle, by, '11:00') })
  }
  const hour = (key: 'dalle' | 'alle', label: string, step: (by: 30 | -30) => void) => (
    <div className={styles.field}>
      <label htmlFor={`${id}-${key}`} className={styles.label}>{label}</label>
      <div className={styles.stepper}>
        <button type="button" className={styles.step} disabled={disabled} aria-label={`${label}: mezz’ora prima`} onClick={() => step(-30)}><Minus size={16} aria-hidden="true" /></button>
        <HourInput id={`${id}-${key}`} disabled={disabled} value={s[key]} onChange={v => onChange({ ...s, [key]: v })} />
        <button type="button" className={styles.step} disabled={disabled} aria-label={`${label}: mezz’ora dopo`} onClick={() => step(30)}><Plus size={16} aria-hidden="true" /></button>
      </div>
    </div>
  )
  return (
    <div className={styles.row}>
      <div className={`${styles.field} ${styles.day}`}>
        <label htmlFor={`${id}-data`} className={styles.label}>Giorno</label>
        <input id={`${id}-data`} type="date" min={min} className={styles.date} disabled={disabled} value={s.data} onChange={e => onChange({ ...s, data: e.target.value })} />
      </div>
      {hour('dalle', 'Dalle', moveStart)}
      {hour('alle', 'Alle', by => onChange({ ...s, alle: stepHour(s.alle, by, '11:00') }))}
    </div>
  )
}
