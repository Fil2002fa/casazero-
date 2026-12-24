'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Input, Label, Select, FieldHelp } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { SISTEMI, SISTEMA_LABELS } from '@/lib/document-classification'
import { useSafeTransition } from '@/lib/use-safe-transition'
import { groupTickets, handOverTicket, setTicketSistema, ungroupTicket } from '../actions'

function useRun() {
  const router = useRouter()
  const { showToast } = useToast()
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useSafeTransition()
  function run(fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) {
    setError(null)
    startTransition(async () => {
      try {
        const r = await fn()
        if (!r.ok) { setError(r.error); return }
        showToast('success', done)
        router.refresh()
      } catch (err) {
        console.error('[segnalazioni] operazione non riuscita', err)
        setError('Non è stato salvato. Controlla la connessione e riprova.')
      }
    })
  }
  return { run, error, isPending }
}

export function SistemaPicker({ id, sistema }: { id: string; sistema: string | null }) {
  const { run, error, isPending } = useRun()
  return (
    <div>
      <Label htmlFor="sistema">Impianto coinvolto</Label>
      <Select id="sistema" value={sistema ?? ''} disabled={isPending} onChange={e => run(() => setTicketSistema({ id, sistema: e.target.value }), 'Impianto salvato.')}>
        <option value="" disabled>Scegli</option>
        {SISTEMI.map(s => <option key={s} value={s}>{SISTEMA_LABELS[s]}</option>)}
      </Select>
      <FieldHelp>Serve a trovare chi l’ha installato. Il residente non lo vede.</FieldHelp>
      {error && <p role="alert" className="mt-1 text-xs text-status-overdue">{error}</p>}
    </div>
  )
}

export function HandOver({ id, to }: { id: string; to: 'impresa' | 'amministratore' }) {
  const { run, error, isPending } = useRun()
  const [asking, setAsking] = useState(false)
  const name = to === 'impresa' ? 'all’impresa' : 'all’amministratore'
  return (
    <div className="space-y-2">
      <p className="text-sm text-neutral-900">{asking ? `Passarla ${name}? Potrai ancora vederla, ma non aggiornarla.` : `Non tocca a te? Passala ${name}.`}</p>
      <div className="flex gap-2">
        {asking ? (
          <>
            <Button disabled={isPending} onClick={() => run(() => handOverTicket({ id }), `Passata ${name}.`)}>{isPending ? 'Passo…' : 'Sì, passala'}</Button>
            <Button variant="ghost" disabled={isPending} onClick={() => setAsking(false)}>Annulla</Button>
          </>
        ) : <Button variant="secondary" onClick={() => setAsking(true)}>Passa {name}</Button>}
      </div>
      {error && <p role="alert" className="text-sm text-status-overdue">{error}</p>}
    </div>
  )
}

export type Linkable = { id: string; label: string; detail: string }

export function GroupBox({ id, group, linkable, groups }: {
  id: string
  group: { id: string; title: string; others: number } | null
  linkable: Linkable[]
  groups: { id: string; title: string }[]
}) {
  const { run, error, isPending } = useRun()
  const [picked, setPicked] = useState<string[]>([])
  const [title, setTitle] = useState('')
  const [existing, setExisting] = useState('')

  if (group) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-neutral-900 break-words">
          Fa parte di <Link href={`/admin/segnalazioni/pratiche/${group.id}`} className="font-medium text-brand-dark underline underline-offset-2">{group.title}</Link>
          {group.others > 0 && `, con ${group.others === 1 ? 'un’altra segnalazione' : `altre ${group.others} segnalazioni`}`}.
        </p>
        <Button variant="secondary" disabled={isPending} onClick={() => run(() => ungroupTicket({ id }), 'Tolta dalla pratica.')}>Togli dalla pratica</Button>
        {error && <p role="alert" className="text-sm text-status-overdue">{error}</p>}
      </div>
    )
  }
  if (linkable.length === 0 && groups.length === 0) {
    return <p className="text-sm text-neutral-500">Non ci sono altre segnalazioni aperte nelle parti comuni di questa residenza.</p>
  }
  return (
    <div className="space-y-4">
      {groups.length > 0 && (
        <div className="space-y-2">
          <Label htmlFor="pratica">Aggiungi a una pratica aperta</Label>
          <div className="flex gap-2">
            <Select id="pratica" value={existing} onChange={e => setExisting(e.target.value)}>
              <option value="">Scegli</option>
              {groups.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
            </Select>
            <Button variant="secondary" disabled={!existing || isPending} onClick={() => run(() => groupTickets({ ids: [id], groupId: existing }), 'Aggiunta alla pratica.')}>Aggiungi</Button>
          </div>
        </div>
      )}
      {linkable.length > 0 && (
        <fieldset className="space-y-2 min-w-0">
          <legend className="text-[13px] font-medium text-neutral-700 mb-2">È lo stesso problema di</legend>
          {linkable.map(l => (
            <label key={l.id} className="flex items-start gap-3 rounded-lg border border-border bg-surface p-3 cursor-pointer has-[:checked]:border-brand-dark">
              <input type="checkbox" className="mt-0.5 w-4 h-4 accent-brand-dark flex-shrink-0" checked={picked.includes(l.id)}
                onChange={e => setPicked(e.target.checked ? [...picked, l.id] : picked.filter(x => x !== l.id))} />
              <span className="min-w-0"><span className="block text-sm font-medium text-neutral-900">{l.label}</span><span className="block text-xs text-neutral-500 line-clamp-2">{l.detail}</span></span>
            </label>
          ))}
          {picked.length > 0 && (
            <div className="space-y-2 pt-1">
              <Label htmlFor="nome-pratica">Nome della pratica</Label>
              <Input id="nome-pratica" value={title} maxLength={80} onChange={e => setTitle(e.target.value)} placeholder="Per esempio: infiltrazione dal tetto" />
              <Button disabled={isPending} onClick={() => run(() => groupTickets({ ids: [id, ...picked], title }), 'Pratica creata.')}>{isPending ? 'Creo…' : 'Crea la pratica'}</Button>
              <FieldHelp>I residenti non vedono la pratica né le segnalazioni degli altri.</FieldHelp>
            </div>
          )}
        </fieldset>
      )}
      {error && <p role="alert" className="text-sm text-status-overdue">{error}</p>}
    </div>
  )
}
