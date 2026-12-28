'use client'

import { useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { CompletionForm } from './CompletionForm'
import styles from './maintenance-v5.module.css'

/** Nel dettaglio il modulo si apre lì dove si legge, senza finestre sopra. */
export function CompletionAction({ itemId, unitId, residenceId }: { itemId: string; unitId: string; residenceId: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  if (!open) return <div className={styles.detailAction}><Button className="min-h-12 px-6 text-base font-semibold" onClick={() => setOpen(true)}>Segna come fatta</Button></div>
  return (
    <section className={styles.completionBox} aria-label="Registra il lavoro">
      <h2>Com’è andata?</h2>
      <CompletionForm itemId={itemId} unitId={unitId} residenceId={residenceId} onCancel={() => setOpen(false)} onDone={() => {
        setOpen(false)
        // Dall'elenco senza scelta la prima voce cambierebbe sotto gli occhi: si resta su questa.
        if (pathname === '/manutenzioni') router.replace(`/manutenzioni/${itemId}`, { scroll: false })
      }} />
    </section>
  )
}
