'use client'

import { useState, useTransition } from 'react'
import { takeChargeN3 } from '@/app/(dashboard)/admin/manutenzioni/actions'
import { CompleteN3Form } from '@/components/CompleteN3Form'
import type { MaintenanceStatus } from '@/types/database'

interface Props {
  itemId: string
  residenceId: string
  status: MaintenanceStatus
  /** Senza chiave AI il pulsante di lettura del rapporto non compare. */
  canRead: boolean
}

export function N3AdminActions({ itemId, residenceId, status, canRead }: Props) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [showCompleteForm, setShowCompleteForm] = useState(false)

  function handleTakeCharge() {
    setError(null)
    startTransition(async () => {
      const result = await takeChargeN3(itemId)
      if (result?.error) setError(result.error)
    })
  }

  if (status === 'scaduta' || status === 'in_attesa') {
    return (
      <div className="space-y-2">
        {error && <p className="text-sm text-semantic-red">{error}</p>}
        <button
          onClick={handleTakeCharge}
          disabled={isPending}
          className="w-full bg-semantic-amber-bg text-semantic-amber border border-semantic-amber/30 rounded-xl py-3 text-sm font-medium disabled:opacity-50 active:scale-[0.98] transition-transform"
        >
          {isPending ? 'Caricamento…' : 'Prendi in carico'}
        </button>
      </div>
    )
  }

  if (status === 'in_corso') {
    if (showCompleteForm) {
      return <CompleteN3Form itemId={itemId} residenceId={residenceId} canRead={canRead} onDone={() => setShowCompleteForm(false)} />
    }

    return (
      <div className="space-y-2">
        {error && <p className="text-sm text-semantic-red">{error}</p>}
        <div className="flex items-center gap-2 text-sm text-semantic-amber bg-semantic-amber-bg rounded-lg px-3 py-2 mb-2">
          <span>In carico all&apos;amministratore</span>
        </div>
        <button
          onClick={() => setShowCompleteForm(true)}
          disabled={isPending}
          className="w-full bg-brand-dark text-white rounded-xl py-3 text-sm font-medium disabled:opacity-50 active:scale-[0.98] transition-transform"
        >
          Segna completata
        </button>
      </div>
    )
  }

  return null
}
