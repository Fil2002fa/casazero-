'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Label, Select, Textarea } from '@/components/ui/Input'
import { TICKET_PLACES, type TicketScope } from '@/lib/tickets'
import { registerTicket } from '../actions'

type Residence = { id: string; name: string; units: { id: string; label: string }[] }

export function RegisterForm({ residences, commonOnly, initialUnit }: { residences: Residence[]; commonOnly: boolean; initialUnit?: string }) {
  const router = useRouter()
  // Aperta dalla scheda di un'unità: residenza e unità sono già scelte.
  const start = residences.find(r => r.units.some(u => u.id === initialUnit))
  const [residenceId, setResidenceId] = useState(start?.id ?? (residences.length === 1 ? residences[0].id : ''))
  const [unitId, setUnitId] = useState(start && initialUnit ? initialUnit : '')
  const [scope, setScope] = useState<TicketScope>(commonOnly ? 'parti_comuni' : 'appartamento')
  const [place, setPlace] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const units = residences.find(r => r.id === residenceId)?.units ?? []

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      try {
        const r = await registerTicket({ unitId, scope, place, description })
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
            <Label htmlFor="ambito">Dove</Label>
            <Select id="ambito" value={scope} onChange={e => { setScope(e.target.value as TicketScope); setPlace('') }}>
              <option value="appartamento">Nell’appartamento</option>
              <option value="parti_comuni">Nelle parti comuni</option>
            </Select>
          </div>
        )}
        <div>
          <Label htmlFor="luogo">Punto preciso</Label>
          <Select id="luogo" value={place} onChange={e => setPlace(e.target.value)}>
            <option value="" disabled>Scegli</option>
            {TICKET_PLACES[scope].map(p => <option key={p} value={p}>{p}</option>)}
          </Select>
        </div>
      </div>
      <div>
        <Label htmlFor="cosa">Cosa ha raccontato</Label>
        <Textarea id="cosa" value={description} onChange={e => setDescription(e.target.value)} maxLength={1000} placeholder="Per esempio: la finestra della camera non chiude bene da due settimane" />
      </div>
      {error && <p role="alert" className="text-sm text-status-overdue">{error}</p>}
      <Button type="submit" disabled={isPending}>{isPending ? 'Salvo…' : 'Registra'}</Button>
    </form>
  )
}
