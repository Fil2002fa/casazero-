'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input, Label } from '@/components/ui/Input'
import type { SupplierChoice } from '@/lib/ticket-supplier'
import type { StaffInput, TicketAssignee } from '@/lib/tickets'
import type { Act } from '../ActForm'

export type Companies = { suggested: SupplierChoice | null; here: SupplierChoice[]; others: SupplierChoice[] }

/** Chi ci va: un appunto di chi segue. CasaZero non avvisa nessuno, e il residente non lo vede. */
export function CompanyBox({ assignee, companies, residence, run, error, isPending }: {
  assignee: TicketAssignee | null
  companies: Companies
  residence: string
  run: Act
  error: string | null
  isPending: boolean
}) {
  const [view, setView] = useState<'main' | 'pick' | 'add'>('main')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const current = assignee?.assignee_name ?? null
  const here = companies.suggested ? [companies.suggested, ...companies.here] : companies.here
  const known = here.find(c => c.name === current)
  const close = () => { setView('main'); setName(''); setPhone('') }
  const choose = (input: StaffInput) => run('incaricato', input, close)

  const list = (title: string, items: SupplierChoice[]) => {
    const rows = items.filter(c => c.name !== current)
    return rows.length > 0 && (
      <div>
        <p className="pb-2 text-[15px] leading-normal text-neutral-600">{title}</p>
        <ul className="max-h-80 overflow-y-auto">
          {rows.map(c => (
            <li key={c.name} className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3">
              <span className="min-w-0"><span className="block font-medium text-neutral-900 break-words">{c.name}</span>{c.note && <span className="block text-[15px] leading-normal text-neutral-600">{c.note}</span>}</span>
              <Button variant="secondary" disabled={isPending} aria-label={`Scegli ${c.name}`} onClick={() => choose({ text: c.name, phone: c.phone ?? '' })}>Scegli</Button>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <h2 className="text-xl font-semibold tracking-tight text-brand-dark">Chi ci va</h2>

      {view === 'main' && (current ? (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-base font-medium text-neutral-900 break-words">{current}</p>
              {assignee?.assignee_phone && <p className="text-base text-neutral-900 tabular-nums">{assignee.assignee_phone}</p>}
              {known?.note && <p className="text-[15px] leading-normal text-neutral-600">{known.note}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={isPending} onClick={() => setView('pick')}>Cambia</Button>
              <Button variant="ghost" disabled={isPending} onClick={() => run('ditta_tolta', {})}>Togli</Button>
            </div>
          </div>
          <p className="text-[15px] leading-normal text-neutral-700">Avvisala tu: CasaZero non le scrive.</p>
        </>
      ) : companies.suggested ? (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-base font-medium text-neutral-900 break-words">{companies.suggested.name}</p>
            <p className="text-[15px] leading-normal text-neutral-600">
              Ha già lavorato a {residence}: {companies.suggested.note}.{' '}
              {companies.suggested.documentUrl && <a href={companies.suggested.documentUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-dark underline underline-offset-2">Apri il documento</a>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={isPending} onClick={() => choose({ text: companies.suggested!.name, phone: companies.suggested!.phone ?? '' })}>Scegli {companies.suggested.name}</Button>
            <Button variant="ghost" onClick={() => setView('pick')}>Un’altra ditta</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[15px] leading-normal text-neutral-600">Segna la ditta o la persona che mandi, così lo sapete tutti.</p>
          <Button variant="secondary" onClick={() => setView('pick')}>Scegli chi ci va</Button>
        </div>
      ))}

      {view === 'pick' && (
        <div className="space-y-4">
          {list(`Hanno lavorato a ${residence}`, here)}
          {list('Altre ditte', companies.others)}
          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            <Button variant="secondary" onClick={() => setView('add')}>Nuova ditta</Button>
            <Button variant="ghost" onClick={close}>Annulla</Button>
          </div>
        </div>
      )}

      {view === 'add' && (
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); choose({ text: name, phone }) }}>
          <p className="text-[15px] leading-normal text-neutral-600">Vale solo per questa segnalazione, non entra tra i fornitori.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label htmlFor="ditta-nome">Nome</Label><Input id="ditta-nome" autoFocus maxLength={80} value={name} onChange={e => setName(e.target.value)} /></div>
            <div><Label htmlFor="ditta-telefono">Telefono, facoltativo</Label><Input id="ditta-telefono" type="tel" maxLength={30} value={phone} onChange={e => setPhone(e.target.value)} /></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={isPending || name.trim().length < 2}>{isPending ? 'Salvo…' : 'Usa questa ditta'}</Button>
            <Button type="button" variant="ghost" onClick={() => setView('pick')}>Annulla</Button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-[15px] leading-normal text-status-overdue">{error}</p>}
    </div>
  )
}
