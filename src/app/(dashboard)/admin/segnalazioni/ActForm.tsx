'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Label, Textarea, FieldHelp } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import type { StaffAction, StaffInput } from '@/lib/tickets'

type Form = {
  title: string
  submit: string
  text: { label: string; placeholder: string; max: number }
  help?: string
}
export type FormAction = Extract<StaffAction, 'visita_annullata' | 'visita_saltata' | 'lavoro_parziale' | 'risolta' | 'respinta' | 'aggiornamento' | 'domanda'>

const FORMS: Record<FormAction, Form> = {
  visita_annullata: { title: 'Perché la visita non si fa più', submit: 'Annulla la visita', text: { label: 'Motivo', placeholder: 'Il residente lo leggerà', max: 1000 } },
  visita_saltata: { title: 'Perché la visita è saltata', submit: 'Salva e riprogramma', text: { label: 'Motivo', placeholder: 'Per esempio: tecnico non disponibile, oppure nessuno in casa', max: 1000 }, help: 'Il residente lo legge. La segnalazione resta aperta.' },
  lavoro_parziale: { title: 'Cosa è stato fatto e cosa manca', submit: 'Salva, resta aperta', text: { label: 'In breve', placeholder: 'Per esempio: controllato lo scarico, va ordinato un ricambio', max: 1000 }, help: 'Il residente lo legge. La segnalazione resta aperta: se aspetti un pezzo, metti un promemoria.' },
  domanda: { title: 'Cosa vuoi chiedere?', submit: 'Manda la domanda', text: { label: 'Domanda', placeholder: 'Per esempio: mi mandi una foto del tubo sotto il lavandino?', max: 500 }, help: 'Risponde nel portale, anche con una foto.' },
  risolta: { title: 'Cosa è stato fatto', submit: 'Risolto, chiedi conferma', text: { label: 'In breve', placeholder: 'Per esempio: sostituita la guarnizione dello scarico', max: 1000 }, help: 'Il residente riceve la domanda “Il problema è risolto?”. Se risponde no, la segnalazione torna in Da fare.' },
  aggiornamento: { title: 'Scrivi al residente', submit: 'Invia', text: { label: 'Messaggio', placeholder: 'Per esempio: il ricambio è arrivato, ora fissiamo la visita', max: 1000 }, help: 'Lo riceve per email e lo trova nella segnalazione, dove può rispondere.' },
  respinta: { title: 'Perché si chiude?', submit: 'Chiudi la segnalazione', text: { label: 'In breve', placeholder: 'Per esempio: la tenda l’ha montata un’altra ditta, senti loro', max: 1000 }, help: 'Il residente legge questa riga e la segnalazione si chiude.' },
}

export type Act = (action: StaffAction, input: StaffInput, onDone?: () => void) => void

/** Un atto alla volta: errore, attesa e aggiornamento della pagina in un posto solo. */
export function useAct(send: (action: StaffAction, input: StaffInput) => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) {
  const router = useRouter()
  const { showToast } = useToast()
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const run: Act = (action, input, onDone) => {
    setError(null)
    startTransition(async () => {
      try {
        const r = await send(action, input)
        if (!r.ok) { setError(r.error); return }
        showToast('success', r.message ?? 'Salvato.')
        onDone?.()
        router.refresh()
      } catch (err) {
        console.error('[segnalazioni] atto non salvato', err)
        setError('Non è stato salvato. Controlla la connessione e riprova.')
      }
    })
  }
  return { run, error, isPending, clear: () => setError(null) }
}

export function ActForm({ action, title, error, isPending, onSubmit, onCancel }: {
  action: FormAction
  title?: string
  error: string | null
  isPending: boolean
  onSubmit: (input: StaffInput) => void
  onCancel: () => void
}) {
  const f = FORMS[action]
  const fid = useId()
  const [text, setText] = useState('')

  return (
    <form className="rounded-xl border border-border bg-background p-4 space-y-4" onSubmit={e => { e.preventDefault(); onSubmit({ text }) }}>
      <p className="text-[15px] leading-normal font-medium text-neutral-900">{title ?? f.title}</p>
      <div>
        <Label htmlFor={fid}>{f.text.label}</Label>
        <Textarea id={fid} value={text} onChange={e => setText(e.target.value)} placeholder={f.text.placeholder} maxLength={f.text.max} autoFocus />
      </div>
      {f.help && <FieldHelp>{f.help}</FieldHelp>}

      {error && <p role="alert" className="text-[15px] leading-normal text-status-overdue">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isPending}>{isPending ? 'Salvo…' : f.submit}</Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={isPending}>Annulla</Button>
      </div>
    </form>
  )
}
