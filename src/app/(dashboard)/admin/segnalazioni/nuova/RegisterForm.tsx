'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Input, Label, Select, Textarea } from '@/components/ui/Input'
import { COMMON_SPOT, TICKET_MAX_SPOT_DETAIL, TICKET_SPOTS } from '@/lib/tickets'
import { registerTicket } from '../actions'

type Residence = { id: string; name: string; units: { id: string; label: string }[] }

export function RegisterForm({ residences, commonOnly, initialUnit }: { residences: Residence[]; commonOnly: boolean; initialUnit?: string }) {
  const router = useRouter()
  // Aperta dalla scheda di un'unità: residenza e unità sono già scelte.
  const start = residences.find(r => r.units.some(u => u.id === initialUnit))
  const [residenceId, setResidenceId] = useState(start?.id ?? (residences.length === 1 ? residences[0].id : ''))
  const [unitId, setUnitId] = useState(start && initialUnit ? initialUnit : '')
  const [spot, setSpot] = useState<string>(commonOnly ? COMMON_SPOT : '')
  const [detail, setDetail] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const units = residences.find(r => r.id === residenceId)?.units ?? []

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      try {
        const r = await registerTicket({ unitId, spot, detail, description })
        if (!r.ok) { setError(r.error); return }
        router.replace(`/admin/segnalazioni/${r.id}`)
      } catch (err) {
        console.error('[segnalazioni] registrazione non riuscita', err)
        setError('Non è stata salvata. Controlla la connessione e riprova.')
      }
    })
  }

  return (
    <form onSubmit={submit} noValidate className="bg-surface rounded-xl border border-border p-4 lg:p-6 space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="residenza">Residenza</Label>
          <Select id="residenza" value={residenceId} onChange={e => { setResidenceId(e.target.value); setUnitId('') }}>
            <option value="" disabled>Scegli</option>
            {residences.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </div>
        <div>
          <Label htmlFor="unita">Chi ha chiamato</Label>
          <Select id="unita" value={unitId} onChange={e => setUnitId(e.target.value)} disabled={!residenceId}>
            <option value="" disabled>Scegli l’unità</option>
            {units.map(u => <option key={u.id} value={u.id}>{u.label}</option>)}
          </Select>
        </div>
        {!commonOnly && (
          <div>
            <Label htmlFor="luogo">Dove</Label>
            <Select id="luogo" value={spot} onChange={e => setSpot(e.target.value)}>
              <option value="" disabled>Scegli</option>
              {TICKET_SPOTS.map(p => <option key={p} value={p}>{p}</option>)}
            </Select>
          </div>
        )}
        <div>
          <Label htmlFor="punto">Dove di preciso, facoltativo</Label>
          <Input id="punto" value={detail} maxLength={TICKET_MAX_SPOT_DETAIL} onChange={e => setDetail(e.target.value)} placeholder={spot === COMMON_SPOT ? 'Per esempio: garage' : 'Per esempio: vicino alla doccia'} />
        </div>
      </div>
      <div>
        <Label htmlFor="cosa">Cosa ha raccontato</Label>
        <Textarea id="cosa" value={description} onChange={e => setDescription(e.target.value)} maxLength={1000} placeholder="Per esempio: la finestra della camera non chiude bene da due settimane" />
      </div>
      {error && <p role="alert" className="text-[15px] leading-normal text-status-overdue">{error}</p>}
      <Button type="submit" disabled={isPending}>{isPending ? 'Salvo…' : 'Registra'}</Button>
    </form>
  )
}
