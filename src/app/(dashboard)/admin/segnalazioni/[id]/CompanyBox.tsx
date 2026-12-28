'use client'

import { useState } from 'react'
import { Phone } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/Button'
import { Input, Label } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { whatsappNumber, whatsappUrl } from '@/lib/supplier-message'
import type { SupplierChoice } from '@/lib/ticket-supplier'
import type { StaffInput, TicketAssignee } from '@/lib/tickets'
import type { Act } from '../ActForm'

export type Companies = { suggested: SupplierChoice | null; why: string | null; here: SupplierChoice[]; others: SupplierChoice[] }

const LINK = 'text-sm font-medium text-brand-dark underline underline-offset-2'
const ANSWERS = [['viene', 'Viene'], ['non_puo', 'Non può'], ['aspetto', 'Aspetto la sua risposta']] as const
const STATES = { viene: ['Viene', 'text-status-done'], aspetto: ['Aspetti la sua risposta', 'text-status-inprogress'], null: ['Da sentire', 'text-neutral-600'] } as const

/** Chi mandi: un appunto di chi segue. Facoltativo, e il residente non lo vede in nessun caso. */
export function CompanyBox({ assignee, companies, residence, resident, message, run, error, isPending }: {
  assignee: TicketAssignee | null
  companies: Companies
  residence: string
  resident: string
  message: string
  run: Act
  error: string | null
  isPending: boolean
}) {
  const [picking, setPicking] = useState(false)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [writing, setWriting] = useState(false)
  const current = assignee?.assignee_name ?? null
  const done = () => { setPicking(false); setAdding(false); setName(''); setPhone('') }
  const choose = (input: StaffInput) => run('incaricato', input, done)

  const row = (c: SupplierChoice) => (
    <li key={c.name} className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3">
      <span className="min-w-0"><span className="block text-sm font-medium text-neutral-900 break-words">{c.name}</span>{c.note && <span className="block text-sm text-neutral-600">{c.note}</span>}</span>
      <Button variant="secondary" disabled={isPending} aria-label={`Scegli ${c.name}`} onClick={() => choose({ text: c.name, phone: c.phone ?? '' })}>Scegli</Button>
    </li>
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold text-text-primary">Chi mandi?</h2>
        <p className="text-sm text-neutral-600">Facoltativo. {resident} non vede il nome.</p>
      </div>
      {!current && assignee?.declined_name && <p className="text-sm text-status-overdue">{assignee.declined_name} non può venire.</p>}

      {current && !picking && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-base font-medium text-neutral-900 break-words">{current}</p>
              <p className={`text-sm font-medium ${STATES[assignee?.assignee_reply ?? 'null'][1]}`}>{STATES[assignee?.assignee_reply ?? 'null'][0]}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" aria-expanded={writing} onClick={() => setWriting(!writing)}>Avvisa su WhatsApp</Button>
              <Button variant="secondary" disabled={isPending} onClick={() => setPicking(true)}>Cambia</Button>
              <Button variant="ghost" disabled={isPending} onClick={() => run('ditta_tolta', {})}>Togli</Button>
            </div>
          </div>
          {writing && <Message phone={assignee?.assignee_phone ?? null} text={message} />}
          <div className="border-t border-border pt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Cosa ti ha detto la ditta">
            <span className="text-sm font-medium text-neutral-900 mr-1">Cosa ti ha detto?</span>
            {ANSWERS.map(([v, label]) => (
              <Button key={v} variant="secondary" disabled={isPending} aria-pressed={assignee?.assignee_reply === v} onClick={() => run('ditta_risposta', { answer: v })}
                className={assignee?.assignee_reply === v ? 'border-brand-dark text-brand-dark bg-brand-dark/6' : undefined}>{label}</Button>
            ))}
          </div>
        </>
      )}

      {!current && !picking && !adding && (
        companies.suggested ? (
          <div className="rounded-xl bg-brand-dark/6 px-4 py-3 space-y-3">
            <div>
              <p className="text-sm text-neutral-600">{companies.why}</p>
              <p className="text-base font-medium text-neutral-900 break-words">{companies.suggested.name}</p>
              <p className="text-sm text-neutral-600">{companies.suggested.note}. {companies.suggested.documentUrl && <a href={companies.suggested.documentUrl} target="_blank" rel="noreferrer" className={LINK}>Apri il documento</a>}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={isPending} onClick={() => choose({ text: companies.suggested!.name, phone: companies.suggested!.phone ?? '' })}>Scegli {companies.suggested.name}</Button>
              <Button variant="secondary" onClick={() => setPicking(true)}>Un’altra ditta</Button>
            </div>
          </div>
        ) : <Button variant="secondary" onClick={() => setPicking(true)}>Scegli una ditta</Button>
      )}

      {(picking || adding) && (
        <div className="rounded-xl border border-border bg-surface p-4">
          {adding ? (
            <form className="space-y-4" onSubmit={e => { e.preventDefault(); choose({ text: name, phone }) }}>
              <p className="text-sm font-medium text-neutral-900">Nuova ditta, solo per questa segnalazione</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Label htmlFor="ditta-nome">Nome</Label><Input id="ditta-nome" autoFocus maxLength={80} value={name} onChange={e => setName(e.target.value)} /></div>
                <div><Label htmlFor="ditta-telefono">Telefono, facoltativo</Label><Input id="ditta-telefono" type="tel" maxLength={30} value={phone} onChange={e => setPhone(e.target.value)} /></div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={isPending || name.trim().length < 2}>{isPending ? 'Salvo…' : 'Usa questa ditta'}</Button>
                <Button type="button" variant="ghost" onClick={() => { setAdding(false); setPicking(true) }}>Annulla</Button>
              </div>
            </form>
          ) : (
            <>
              <CompanyList title={`Hanno lavorato a ${residence}`} items={(current && companies.suggested ? [companies.suggested, ...companies.here] : companies.here).filter(c => c.name !== current)} row={row} />
              <CompanyList title="Altre ditte" items={companies.others.filter(c => c.name !== current)} row={row} />
              <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                <Button variant="secondary" onClick={() => { setPicking(false); setAdding(true) }}>Nuova ditta</Button>
                <Button variant="ghost" onClick={done}>Chiudi</Button>
              </div>
            </>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-status-overdue">{error}</p>}
    </div>
  )
}

function CompanyList({ title, items, row }: { title: string; items: SupplierChoice[]; row: (c: SupplierChoice) => React.ReactNode }) {
  if (items.length === 0) return null
  return <div className="mb-3"><p className="pb-2 text-sm text-neutral-600">{title}</p><ul className="max-h-80 overflow-y-auto">{items.map(row)}</ul></div>
}

/** Il testo è pronto, lo manda una persona. CasaZero non sa se è partito. */
function Message({ phone, text }: { phone: string | null; text: string }) {
  const { showToast } = useToast()
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      showToast('success', 'Testo copiato.')
    } catch (err) {
      console.error('[segnalazioni] copia non riuscita', err)
      showToast('error', 'Non si è copiato: selezionalo a mano.')
    }
  }
  return (
    <div className="rounded-xl bg-background border border-border p-4 space-y-3" aria-label="Messaggio per la ditta">
      <p className="text-sm text-neutral-900 whitespace-pre-line break-words">{text}</p>
      <div className="flex flex-wrap gap-2">
        <a href={whatsappUrl(phone, text)} target="_blank" rel="noreferrer" className={buttonVariants('primary')}>Apri WhatsApp</a>
        <Button variant="secondary" onClick={copy}>Copia il testo</Button>
        {phone && <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className={buttonVariants('secondary')}><Phone className="w-4 h-4 mr-2" strokeWidth={1.6} aria-hidden="true" />Chiama la ditta</a>}
      </div>
      <p className="text-sm text-neutral-600">{whatsappNumber(phone) ? 'Si apre WhatsApp con questo messaggio. Lo invii tu.' : 'Non c’è un cellulare salvato: in WhatsApp scegli tu il contatto. Lo invii tu.'}</p>
    </div>
  )
}
