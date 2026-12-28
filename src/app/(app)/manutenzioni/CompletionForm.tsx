'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Paperclip } from 'lucide-react'
import { Textarea, Label } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { todayISO } from '@/lib/maintenance-status'
import { dateLongIT } from '@/lib/ticket-visits'
import { completeN2 } from './actions'
import styles from './maintenance-v5.module.css'

/** Registra un lavoro fatto. Uno solo: nel dettaglio e nella finestra dell'elenco. */
export function CompletionForm({ itemId, unitId, residenceId, onDone, onCancel }: {
  itemId: string
  unitId: string
  residenceId: string
  onDone: () => void
  onCancel: () => void
}) {
  const router = useRouter()
  const { showToast } = useToast()
  const [pending, startTransition] = useTransition()
  const [fileName, setFileName] = useState<string | null>(null)
  const formRef = useRef<HTMLFormElement>(null)

  // Una sola costante per la data: quella mostrata è la stessa che finisce nel
  // fascicolo. Ricalcolarla per il display la farebbe divergere dall'hidden field
  // (todayISO è UTC: in Italia prima delle 02:00 è ancora il giorno prima).
  const [completedAt] = useState(todayISO)

  function handleSubmit(formData: FormData) {
    startTransition(async () => {
      const result = await completeN2(formData)
      if (result?.error) {
        showToast('error', result.error)
      } else {
        formRef.current?.reset()
        onDone()
        showToast('success', 'Registrato nel fascicolo.')
        router.refresh()
      }
    })
  }

  return (
    <form ref={formRef} action={handleSubmit} className={styles.completion}>
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="unitId" value={unitId} />
      <input type="hidden" name="residenceId" value={residenceId} />
      <input type="hidden" name="completedAt" value={completedAt} />
      <p className={styles.completionDate}>Data dell&apos;intervento: <strong>{dateLongIT(completedAt)}</strong></p>
      <div className={styles.completionFields}>
        <div>
          <Label htmlFor="completion-notes">Note <span className="font-normal text-neutral-500">(facoltativo)</span></Label>
          <Textarea id="completion-notes" name="notes" rows={4} placeholder="Per esempio: fatto su tutte, la porta finestra è ancora dura" />
        </div>
        <div className={styles.completionFile}>
          <Label htmlFor="completion-attachment">Foto o ricevuta <span className="font-normal text-neutral-500">(facoltativo)</span></Label>
          <label className={styles.pick}>
            <Paperclip size={18} aria-hidden="true" />
            <span>{fileName ?? 'Scegli un file'}</span>
            <input id="completion-attachment" type="file" name="attachment" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => setFileName(e.target.files?.[0]?.name ?? null)} />
          </label>
        </div>
      </div>
      <div className={styles.completionActions}>
        <Button type="submit" disabled={pending}>{pending ? 'Registrazione in corso…' : 'Registra nel fascicolo'}</Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={onCancel}>Annulla</Button>
        <p>Resta nel fascicolo della casa e non si può cancellare.</p>
      </div>
    </form>
  )
}
