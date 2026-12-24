'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import { ArrowUpRight, FileText, Search, Sparkles, TriangleAlert, Wrench } from 'lucide-react'
import { QUESTION_MAX, type Answer } from '@/lib/house-search'
import { pluralize } from '@/lib/pluralize'
import home from '../home.module.css'
import forms from '../segnalazioni/segnalazioni.module.css'
import styles from './cerca.module.css'

type Result = { title: string; detail: string | null; kind: 'documento' | 'piano'; page: number | null; href: string; text: { text: string; hit: boolean }[] }
type SearchResponse = { results: Result[]; unreadable: string[]; pending: number; danger: boolean }

const EXAMPLES = ['Come pulisco i filtri?', 'Quanto dura la garanzia dei serramenti?', 'Chi ha fatto l’impianto termico?']

async function post<T>(body: Record<string, unknown>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/cerca', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const json = await res.json().catch(() => null)
    if (res.ok && json) return { ok: true, data: json as T }
    return { ok: false, error: (json as { error?: string } | null)?.error ?? 'La ricerca non funziona in questo momento. Riprova tra poco.' }
  } catch (err) {
    console.error('[cerca] richiesta fallita', err)
    return { ok: false, error: 'Controlla la connessione e riprova.' }
  }
}

function SourceLink({ href, plan, className, children }: { href: string; plan: boolean; className: string; children: React.ReactNode }) {
  return plan
    ? <Link href={href} className={className}>{children}</Link>
    : <a href={href} target="_blank" rel="noreferrer" className={className}>{children}</a>
}

export function SearchHouse({ answersEnabled }: { answersEnabled: boolean }) {
  const [text, setText] = useState('')
  const [asked, setAsked] = useState('')
  const [data, setData] = useState<SearchResponse | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [answer, setAnswer] = useState<Answer | 'none' | null>(null)
  const [answering, setAnswering] = useState(false)
  const [answerError, setAnswerError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // Conta solo l'ultima ricerca: una risposta in ritardo non copre quella nuova.
  const run = useRef(0)

  async function search(question: string) {
    const q = question.trim()
    if (q.length < 2) { inputRef.current?.focus(); return }
    const id = ++run.current
    setText(q); setAsked(q); setData(null); setError(null); setAnswer(null); setAnswerError(null); setAnswering(false); setSearching(true)
    inputRef.current?.blur()
    const r = await post<SearchResponse>({ domanda: q })
    if (id !== run.current) return
    setSearching(false)
    if (r.ok) setData(r.data)
    else setError(r.error)
  }

  async function ask() {
    const id = run.current
    setAnswering(true); setAnswerError(null)
    const r = await post<{ answer: Answer | null }>({ domanda: asked, risposta: true })
    if (id !== run.current) return
    setAnswering(false)
    if (r.ok) setAnswer(r.data.answer ?? 'none')
    else setAnswerError(r.error)
  }

  return (
    <>
      <form role="search" className={styles.bar} onSubmit={e => { e.preventDefault(); void search(text) }}>
        <input
          ref={inputRef} type="search" enterKeyHint="search" value={text} maxLength={QUESTION_MAX} onChange={e => setText(e.target.value)}
          aria-label="Cosa cerchi" placeholder="Per esempio: filtri della VMC" className={styles.input}
        />
        <button type="submit" className={styles.go} disabled={searching} aria-label="Cerca"><Search size={19} aria-hidden="true" /></button>
      </form>

      {!asked && (
        <div className={styles.examples}>
          {EXAMPLES.map(e => <button key={e} type="button" onClick={() => void search(e)}>{e}</button>)}
        </div>
      )}

      <div aria-live="polite" aria-busy={searching || answering}>
        {searching && (
          <div className={styles.waiting}>
            <span /><span /><span />
            <p>Cerco nei tuoi documenti. La prima volta può volerci qualche secondo.</p>
          </div>
        )}
        {error && <p className={forms.error} role="alert">{error}</p>}

        {data?.danger && (
          <div className={forms.alert} role="alert">
            <TriangleAlert size={17} aria-hidden="true" />
            <span>Se c’è gas, fumo o una scossa, non cercare qui: esci e chiama subito il <a href="tel:112">112</a>.</span>
          </div>
        )}

        {data && data.results.length > 0 && !data.danger && answersEnabled && answer === null && (
          <div className={styles.askBox}>
            <button type="button" className={forms.secondary} onClick={() => void ask()} disabled={answering}>
              <Sparkles size={16} aria-hidden="true" /> {answering ? 'Leggo i passaggi…' : 'Fammi una risposta breve'}
            </button>
            {answerError ? <p className={forms.note} role="alert">{answerError}</p>
              : <p className={forms.note}>La scrive un’AI, solo con i passaggi qui sotto. Domanda e passaggi vengono inviati al servizio che la genera.</p>}
          </div>
        )}
        {answer === 'none' && (
          <div className={styles.answer}><p>Nei tuoi documenti non c’è una risposta sicura. Guarda i passaggi qui sotto, oppure chiedi all’impresa.</p></div>
        )}
        {answer && answer !== 'none' && (
          <section className={styles.answer} aria-label="Risposta">
            <p className={styles.answerText}>{answer.text}</p>
            <ul>
              {answer.sources.map((s, i) => (
                <li key={i}>
                  <SourceLink href={s.href} plan={s.href.startsWith('/manutenzioni/')} className={styles.cite}>
                    <strong>{s.title}{s.page ? `, pagina\u00a0${s.page}` : ''}</strong>
                    <span>“{s.quote}”</span>
                  </SourceLink>
                </li>
              ))}
            </ul>
            <p className={forms.note}>Risposta scritta da un’AI. Prima di fare qualcosa, apri la pagina e leggi.</p>
          </section>
        )}

        {data && data.results.length > 0 && (
          <section aria-label="Passaggi trovati">
            <div className={home.sectionHeader}><h2 className={home.sectionTitle}>Dove se ne parla</h2><span className={home.sectionCount}>{pluralize(data.results.length, 'punto', 'punti')}</span></div>
            {data.results.map((r, i) => (
              <SourceLink key={i} href={r.href} plan={r.kind === 'piano'} className={styles.result}>
                <span className={styles.resultHead}>
                  {r.kind === 'piano' ? <Wrench size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
                  <span className={styles.resultTitle}>{r.title}</span>
                  {r.page && <span className={styles.page}>pag. {r.page}</span>}
                  <ArrowUpRight size={15} aria-hidden="true" />
                </span>
                {r.detail && <span className={styles.detail}>{r.detail}</span>}
                <span className={styles.text}>{r.text.map((t, n) => (t.hit ? <mark key={n}>{t.text}</mark> : t.text))}</span>
              </SourceLink>
            ))}
          </section>
        )}

        {data && data.results.length === 0 && !data.danger && (
          <div className={home.empty}>
            <strong>Non ho trovato niente</strong>
            Prova con una parola sola, per esempio “filtri” o “garanzia”. Se qualcosa non funziona, segnalalo.
            <Link href="/segnalazioni/nuova" className={forms.secondary} style={{ marginTop: 14 }}>Segnala un problema</Link>
          </div>
        )}

        {data && (data.unreadable.length > 0 || data.pending > 0) && (
          <p className={forms.note}>
            {data.pending > 0 && `Non ho ancora letto ${pluralize(data.pending, 'documento', 'documenti')}: riprova tra poco per una ricerca completa. `}
            {data.unreadable.length > 0 && <>Non riesco a leggere il testo di: {[...new Set(data.unreadable)].join(', ')}. <Link href="/documenti" className={styles.inline}>Aprili dai Documenti</Link>.</>}
          </p>
        )}
      </div>
    </>
  )
}
