'use client'

import { useState } from 'react'
import { CalendarCheck } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { formatDateIT } from '@/lib/formatDate'
import { RegistraConsegnaModal } from '../RegistraConsegnaModal'

type Props = Omit<React.ComponentProps<typeof RegistraConsegnaModal>, 'onClose'>

/** La consegna sta nella scheda della casa: stessa finestra di "Unità e inviti", un solo posto dove cambia. */
export function DeliveryCard(props: Props) {
  const [open, setOpen] = useState(false)
  const date = props.unit.deliveryDate
  return (
    <section aria-label="Consegna" className={`bg-surface rounded-xl border p-4 lg:p-6 ${date ? 'border-border' : 'border-brand-dark'}`}>
      <h2 className="text-sm font-medium text-neutral-900 mb-3">Consegna</h2>
      <p className="flex items-center gap-2 text-sm text-neutral-900 tabular-nums"><CalendarCheck className="w-4 h-4 text-neutral-500" strokeWidth={1.6} aria-hidden="true" />{date ? formatDateIT(date) : 'Non ancora consegnata'}</p>
      <p className="mt-1 mb-4 text-xs text-neutral-500">{date ? 'Da qui partono le scadenze delle manutenzioni.' : 'Quando dai le chiavi registra la data: partono le manutenzioni e puoi invitare il residente.'}</p>
      <Button variant={date ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>{date ? 'Modifica data di consegna' : 'Registra consegna'}</Button>
      {open && <RegistraConsegnaModal {...props} onClose={() => setOpen(false)} />}
    </section>
  )
}
