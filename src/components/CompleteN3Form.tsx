'use client'

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, Eye, FileText, Loader2, ScanText, TriangleAlert } from 'lucide-react'
import { completeN3 } from '@/app/(dashboard)/admin/manutenzioni/actions'
import { trackObservations } from '@/app/(dashboard)/admin/segnalazioni/actions'
import { Button } from '@/components/ui/Button'
import { FieldHelp, Input, Label, Textarea } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { formatDateIT } from '@/lib/formatDate'
import { REPORT_MAX_BYTES, reportNotes, reportWarnings, type ReportField, type ReportReading } from '@/lib/report-reading'
import { dayIT } from '@/lib/tickets'
import { useSafeTransition } from '@/lib/use-safe-transition'

/** Da dove viene un dato proposto: pagina e frase, e se la frase è stata ritrovata nel documento. */
function Source({ field }: { field: Pick<ReportField, 'check' | 'page' | 'quote'> }) {
  const ok = field.check === 'verificato'
  return (
    <p className={`mt-1 flex items-start gap-1.5 text-xs ${ok ? 'text-neutral-500' : 'text-status-inprogress'}`}>
      {ok ? <CircleCheck className="w-3.5 h-3.5 mt-px flex-shrink-0" strokeWidth={1.8} aria-hidden="true" /> : <Eye className="w-3.5 h-3.5 mt-px flex-shrink-0" strokeWidth={1.8} aria-hidden="true" />}
      <span className="min-w-0 break-words">
        {ok ? 'Dal rapporto' : 'Da controllare sul rapporto'}{field.page ? `, pag. ${field.page}` : ''}{field.quote ? `: “${field.quote}”` : ''}
      </span>
    </p>
  )
}

const NotFound = () => <p className="mt-1 text-xs text-neutral-500">Non trovato nel rapporto: scrivilo tu.</p>

/**
 * Completamento di una voce condominiale. Il rapporto si può far leggere: i
 * campi si riempiono, ma niente si salva finché la persona non conferma.
 */
export function CompleteN3Form({ itemId, residenceId, onDone }: { itemId: string; residenceId: string; onDone: () => void }) {
  const router = useRouter()
  const { showToast } = useToast()
  const fid = useId()
  const [today] = useState(() => dayIT(new Date().toISOString()))
  const [date, setDate] = useState(today)
  const [company, setCompany] = useState('')
  const [notes, setNotes] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [reading, setReading] = useState<ReportReading | null>(null)
  const [track, setTrack] = useState<number[]>([])
  const [isReading, setIsReading] = useState(false)
  const [readError, setReadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useSafeTransition()
  // Se cambia il file mentre si legge, la risposta vecchia non deve riempire i campi.
  const readId = useRef(0)

  function pickFile(f: File | null) {
    readId.current++
    // Vercel rifiuta richieste oltre 4,5 MB: meglio dirlo subito che perdere il file.
    const tooBig = f !== null && f.size > REPORT_MAX_BYTES
    setFile(tooBig ? null : f); setReading(null); setTrack([]); setIsReading(false)
    setReadError(tooBig ? 'Il file supera 4 MB e non si può allegare. Prova con un PDF più leggero.' : null)
  }

  async function read() {
    if (!file) return
    const id = ++readId.current
    setReadError(null); setIsReading(true)
    try {
      const body = new FormData()
      body.set('itemId', itemId)
      body.set('file', file)
      const res = await fetch('/api/read-report', { method: 'POST', body })
      const json = await res.json().catch(() => null) as { reading?: ReportReading; error?: string } | null
      if (id !== readId.current) return
      if (!res.ok || !json?.reading) {
        setReadError(json?.error ?? 'Non sono riuscito a leggere il rapporto. Compila a mano.')
        return
      }
      const r = json.reading
      setReading(r)
      // La data proposta "oggi" non è un dato del rapporto: se manca, il campo si svuota.
      setDate(r.date?.value ?? '')
      if (r.company) setCompany(r.company.value)
      const proposed = reportNotes(r)
      if (proposed) setNotes(prev => (prev.trim() ? `${prev.trim()}\n${proposed}` : proposed))
      setTrack(r.observations.map((_, i) => i))
    } catch (err) {
      console.error('[completamento] lettura rapporto fallita', err)
      if (id === readId.current) setReadError('Non sono riuscito a leggere il rapporto. Controlla la connessione o compila a mano.')
    } finally {
      if (id === readId.current) setIsReading(false)
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!date) { setError('Scrivi il giorno in cui è stato fatto il lavoro.'); return }
    const form = new FormData()
    form.set('itemId', itemId); form.set('residenceId', residenceId); form.set('completedAt', date)
    form.set('performedByName', company.trim()); form.set('notes', notes.trim())
    if (file) form.set('verbale', file)
    startTransition(async () => {
      try {
        const result = await completeN3(form)
        if (result?.error) { setError(result.error); return }
        if (result.attachmentFailed) {
          showToast('warning', 'Completamento salvato, ma il rapporto non è stato allegato. Conservalo e avvisa l’assistenza.', { persistent: true })
        }
        const chosen = reading ? reading.observations.filter((_, i) => track.includes(i)).map(o => ({ text: o.text, due: o.due })) : []
        if (chosen.length > 0) {
          const t = await trackObservations({ itemId, observations: chosen })
          if (!t.ok) showToast('warning', `Completamento salvato. ${t.error}`, { persistent: true })
          else if (!result.attachmentFailed) showToast('success', t.created === 1 ? 'Salvato. L’osservazione è in Parti comuni.' : `Salvato. ${t.created} osservazioni sono in Parti comuni.`)
        } else if (!result.attachmentFailed) showToast('success', 'Completamento salvato nel fascicolo.')
        onDone()
        router.refresh()
      } catch (err) {
        console.error('[completamento] salvataggio fallito', err)
        setError('Non so se è stato salvato: controlla la connessione, aggiorna la pagina e guarda lo storico prima di riprovare.')
      }
    })
  }

  const warnings = reading ? reportWarnings(reading) : []

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="rounded-xl border border-border bg-background p-4 space-y-3">
        <Label htmlFor={`${fid}-f`} className="mb-0">Rapporto del tecnico <span className="font-normal text-neutral-500">(facoltativo)</span></Label>
        <input
          id={`${fid}-f`} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={isPending}
          onChange={e => { const f = e.target.files?.[0] ?? null; pickFile(f); if (f && f.size > REPORT_MAX_BYTES) e.target.value = '' }}
          className="w-full text-sm text-neutral-600 cursor-pointer file:mr-3 file:h-11 md:file:h-9 file:px-4 file:rounded-lg file:border file:border-solid file:border-border file:text-sm file:font-medium file:bg-surface file:text-neutral-900"
        />
        {file && !reading && (
          <div>
            <Button type="button" variant="secondary" onClick={read} disabled={isReading || isPending}>
              {isReading
                ? <><Loader2 className="w-4 h-4 mr-2 animate-spin motion-reduce:animate-none" aria-hidden="true" />Leggo il rapporto…</>
                : <><ScanText className="w-4 h-4 mr-2" strokeWidth={1.6} aria-hidden="true" />Leggi e compila</>}
            </Button>
            <FieldHelp>Il file viene inviato a un servizio AI per la lettura. Controlli tu prima di salvare.</FieldHelp>
          </div>
        )}
        {readError && <p role="alert" className="text-sm text-status-overdue">{readError}</p>}
        {reading && (
          <p role="status" className="flex items-start gap-2 text-sm text-neutral-900">
            <FileText className="w-4 h-4 mt-0.5 flex-shrink-0" strokeWidth={1.6} aria-hidden="true" />
            Ho riempito quello che ho trovato. Controlla e correggi: si salva solo quando confermi.
          </p>
        )}
      </div>

      {warnings.map(w => (
        <p key={w} role="alert" className="flex items-start gap-2 rounded-xl bg-status-inprogress/8 text-status-inprogress p-4 text-sm">
          <TriangleAlert className="w-4 h-4 mt-0.5 flex-shrink-0" strokeWidth={1.8} aria-hidden="true" />{w}
        </p>
      ))}

      <div>
        <Label htmlFor={`${fid}-d`}>Giorno del lavoro</Label>
        <Input id={`${fid}-d`} type="date" value={date} max={today} onChange={e => setDate(e.target.value)} className="max-w-xs" />
        {reading && (reading.date ? <Source field={reading.date} /> : <NotFound />)}
      </div>
      <div>
        <Label htmlFor={`${fid}-c`}>Chi l’ha eseguito <span className="font-normal text-neutral-500">(facoltativo)</span></Label>
        <Input id={`${fid}-c`} value={company} maxLength={120} onChange={e => setCompany(e.target.value)} placeholder="Nome fornitore o ditta" />
        {reading && (reading.company ? <Source field={reading.company} /> : <NotFound />)}
      </div>
      <div>
        <Label htmlFor={`${fid}-n`}>Note <span className="font-normal text-neutral-500">(facoltative)</span></Label>
        <Textarea id={`${fid}-n`} value={notes} rows={reading ? 7 : 3} onChange={e => setNotes(e.target.value)} placeholder="Descrivi l'intervento…" />
        {reading?.outcome && <Source field={reading.outcome} />}
        <FieldHelp>Vanno nel fascicolo, che non si può modificare dopo. Non scrivere importi.</FieldHelp>
      </div>

      {reading?.nextDate && (
        <div className="rounded-xl border border-border p-4">
          <p className="text-sm text-neutral-900">Il rapporto indica la prossima visita il <strong className="font-medium">{formatDateIT(reading.nextDate.value)}</strong>.</p>
          <Source field={reading.nextDate} />
          <FieldHelp>La prossima scadenza la calcola il piano, dal giorno del lavoro. Se non coincide, avvisa l’impresa.</FieldHelp>
        </div>
      )}

      {reading && reading.observations.length > 0 && (
        <fieldset className="rounded-xl border border-border p-4 space-y-3 min-w-0">
          <legend className="px-1 text-[13px] font-medium text-neutral-700">Da non dimenticare</legend>
          <p className="text-sm text-neutral-500">Quelle scelte diventano problemi da seguire in Parti comuni.</p>
          {reading.observations.map((o, i) => (
            <label key={i} className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" className="mt-0.5 w-4 h-4 accent-brand-dark flex-shrink-0" checked={track.includes(i)}
                onChange={e => setTrack(e.target.checked ? [...track, i] : track.filter(x => x !== i))} />
              <span className="min-w-0">
                <span className="block text-sm text-neutral-900 break-words">{o.text}{o.due ? `, entro il ${formatDateIT(o.due)}` : ''}</span>
                <Source field={o} />
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {error && <p role="alert" className="text-sm text-status-overdue">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isPending || isReading}>{isPending ? 'Salvo…' : 'Conferma e salva'}</Button>
        <Button type="button" variant="ghost" onClick={onDone} disabled={isPending}>Annulla</Button>
      </div>
    </form>
  )
}
