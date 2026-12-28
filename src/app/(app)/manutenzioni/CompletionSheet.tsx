'use client'

import { BottomSheet } from '@/components/ui/BottomSheet'
import { formatUnitLabel } from '@/lib/formatUnitLabel'
import { CompletionForm } from './CompletionForm'

/** Dall'elenco del telefono, senza aprire il dettaglio. */
export function CompletionSheet({ onClose, itemId, unitId, residenceId, title, residenceName, unitLabel }: {
  onClose: () => void
  itemId: string
  unitId: string
  residenceId: string
  title: string
  residenceName: string
  unitLabel: string
}) {
  return (
    <BottomSheet open onClose={onClose} title={title} subtitle={<>Verrà registrato nel fascicolo di {residenceName} · {formatUnitLabel(unitLabel)}</>}>
      <CompletionForm itemId={itemId} unitId={unitId} residenceId={residenceId} onDone={onClose} onCancel={onClose} />
    </BottomSheet>
  )
}
