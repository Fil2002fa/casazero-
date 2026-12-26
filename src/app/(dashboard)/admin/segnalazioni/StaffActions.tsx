'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { GROUP_ACTIONS, canStaffDo, type TicketStatus } from '@/lib/tickets'
import { ActForm, useAct, type FormAction } from './ActForm'
import { actOnGroup } from './actions'

const LABELS: Partial<Record<FormAction, string>> = {
  prossima_azione: 'Prometti un aggiornamento',
  aggiornamento: 'Invia una novità',
  incaricato: 'Chi interviene',
  risolta: 'Segna come risolte',
  respinta: 'Non accogliere',
}

/** Gli atti di una pratica: lo stesso aggiornamento per tutte le segnalazioni collegate. */
export function StaffActions({ groupId, statuses, today }: { groupId: string; statuses: TicketStatus[]; today: string }) {
  const [open, setOpen] = useState<FormAction | null>(null)
  const { run, error, isPending, clear } = useAct(async (action, input) => {
    const r = await actOnGroup({ groupId, action, ...input })
    return r.ok ? { ok: true, message: r.done === 1 ? 'Aggiornata 1 segnalazione.' : `Aggiornate ${r.done} segnalazioni.` } : r
  })
  const can = (a: (typeof GROUP_ACTIONS)[number]) => GROUP_ACTIONS.includes(a) && statuses.some(s => canStaffDo(a, s))
  const list = (Object.keys(LABELS) as FormAction[]).filter(can)
  if (!can('presa_in_carico') && list.length === 0) return null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {can('presa_in_carico') && <Button onClick={() => run('presa_in_carico', {})} disabled={isPending}>{isPending && !open ? 'Salvo…' : 'Prendi in carico'}</Button>}
        {list.map(a => (
          <Button key={a} variant="secondary" aria-expanded={open === a} disabled={isPending} onClick={() => { clear(); setOpen(open === a ? null : a) }}
            className={open === a ? 'border-brand-dark text-brand-dark' : undefined}>
            {LABELS[a]}
          </Button>
        ))}
      </div>
      {open && <ActForm key={open} action={open} today={today} error={error} isPending={isPending} onCancel={() => { clear(); setOpen(null) }} onSubmit={input => run(open, input, () => setOpen(null))} />}
      {error && !open && <p role="alert" className="text-sm text-status-overdue">{error}</p>}
    </div>
  )
}
