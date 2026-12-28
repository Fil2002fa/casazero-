'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { ManutenzioniList } from './ManutenzioniList'
import { MaintenanceHeader } from './MaintenanceHeader'
import styles from './maintenance-v5.module.css'
import type { ListItem } from './plan'

/**
 * Elenco e dettaglio. Sul telefono si vede uno dei due, da 1024px stanno affiancati:
 * l'elenco sta nel layout, quindi scegliendo un'altra voce non si ricarica.
 */
export function PlanShell({ items, today, residenceName, unitLabel, firstId, summary, children }: {
  items: ListItem[]
  today: string
  residenceName: string
  unitLabel: string
  firstId: string | null
  summary: string
  children: React.ReactNode
}) {
  const { id } = useParams<{ id?: string }>()
  const [empty, setEmpty] = useState(false)
  return (
    <div className={styles.split}>
      <div className={`${styles.listPage} ${id ? styles.phoneHidden : ''}`}>
        <MaintenanceHeader residenceName={residenceName} unitLabel={unitLabel} />
        <div className={styles.view}>
          <header>
            <h1 className={styles.pageTitle}>Manutenzioni</h1>
            <p className={`${styles.lead} ${styles.onlyPhone}`}>Le cose da fare, quelle in arrivo e gli interventi del condominio. Tutto in un posto.</p>
            <p className={`${styles.lead} ${styles.onlyWide}`}>{summary}</p>
          </header>
          <ManutenzioniList items={items} today={today} residenceName={residenceName} unitLabel={unitLabel} selectedId={id ?? firstId} onEmpty={setEmpty} />
        </div>
      </div>
      <div className={`${styles.detailSide} ${id ? '' : styles.phoneHidden}`} hidden={empty}>{children}</div>
    </div>
  )
}
