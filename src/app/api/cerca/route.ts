import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/admin'
import { requireCaller } from '@/lib/require-caller'
import { isServiceUnavailableError, parseJsonResponse } from '@/lib/ai-errors'
import { getActiveUnitId } from '@/lib/resident-active-unit.server'
import { loadHouseSources } from '@/lib/house-sources.server'
import {
  ANSWERS_PER_DAY, ANSWER_MODEL, ANSWER_PASSAGES, ANSWER_SCHEMA, ANSWER_SYSTEM_PROMPT, QUESTION_MAX,
  answerUserMessage, checkAnswer, highlight, searchPassages, soundsDangerous,
} from '@/lib/house-search'

// POST /api/cerca { domanda, risposta? }
//  senza `risposta`  ricerca nei documenti, nessuna AI
//  risposta: true    risposta breve dell'AI sui passaggi trovati, con le fonti
// La domanda sta nel corpo, mai nell'indirizzo, e non si salva.

export const runtime = 'nodejs'
export const maxDuration = 60

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })
const RETRY = 'La ricerca non funziona in questo momento. Riprova tra poco.'

export async function POST(req: NextRequest) {
  const caller = await requireCaller('cerca', ['client'])
  if ('error' in caller) return fail(caller.error, caller.error === 'Non autenticato' ? 401 : 403)

  const body = await req.json().catch(() => null) as { domanda?: unknown; risposta?: unknown } | null
  const question = typeof body?.domanda === 'string' ? body.domanda.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim() : ''
  if (question.length < 2) return fail('Scrivi cosa cerchi.', 400)
  if (question.length > QUESTION_MAX) return fail(`Scrivi una domanda più breve, al massimo ${QUESTION_MAX} caratteri.`, 400)
  const danger = soundsDangerous(question)

  const supabase = await createClient()
  const active = await getActiveUnitId(supabase, caller.userId, 'cerca')
  if ('error' in active) return fail(active.error, 409)
  const { data: unit, error: unitError } = await supabase.from('units').select('id, residence_id').eq('id', active.unitId).maybeSingle()
  if (unitError || !unit) {
    console.error('[cerca] lettura unità fallita', { userId: caller.userId, unitError })
    return fail(RETRY, 500)
  }
  const house = await loadHouseSources(supabase, { id: unit.id as string, residenceId: unit.residence_id as string })
  if ('error' in house) return fail(RETRY, 500)

  if (body?.risposta !== true) {
    const results = searchPassages(question, house.sources).map(p => ({
      title: p.source.title, detail: p.source.detail, kind: p.source.kind, page: p.page,
      href: p.page ? `${p.source.href}#page=${p.page}` : p.source.href,
      text: highlight(p.text, question),
    }))
    return NextResponse.json({ results, unreadable: house.unreadable, pending: house.pending, danger })
  }

  // ── Risposta AI ──
  // Davanti a un pericolo non si risponde con un testo: c'è il 112 a schermo.
  if (danger) return NextResponse.json({ answer: null })
  const passages = searchPassages(question, house.sources, ANSWER_PASSAGES)
  if (passages.length === 0) return NextResponse.json({ answer: null })
  if (!process.env.ANTHROPIC_API_KEY?.trim()) return fail('La risposta automatica non è attiva. Qui sotto trovi i passaggi.', 503)

  const svc = createServiceClient()
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { count, error: countError } = await svc.from('answer_usage').select('id', { count: 'exact', head: true }).eq('profile_id', caller.userId).gte('created_at', since)
  if (countError || count === null) {
    console.error('[cerca] conteggio risposte fallito', { userId: caller.userId, countError })
    return fail(RETRY, 500)
  }
  if (count >= ANSWERS_PER_DAY) return fail('Per oggi hai finito le risposte automatiche. La ricerca nei documenti funziona sempre.', 429)
  // Si conta prima di chiamare: richieste in parallelo non devono superare il tetto di molto.
  const { error: usageError } = await svc.from('answer_usage').insert({ profile_id: caller.userId })
  if (usageError) {
    console.error('[cerca] conteggio non salvato', { userId: caller.userId, usageError })
    return fail(RETRY, 500)
  }

  try {
    const response = await new Anthropic().messages.create(
      {
        model: ANSWER_MODEL,
        max_tokens: 1024,
        thinking: { type: 'disabled' },
        system: [{ type: 'text', text: ANSWER_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
        output_config: { format: { type: 'json_schema', schema: ANSWER_SCHEMA as unknown as Record<string, unknown> } },
        messages: [{ role: 'user', content: answerUserMessage(question, passages) }],
      },
      { maxRetries: 1, timeout: 40_000 },
    )
    const answer = checkAnswer(parseJsonResponse(response), passages)
    // Mai la domanda nei log: può contenere fatti privati.
    console.log('[ai-usage]', JSON.stringify({ route: 'cerca', passages: passages.length, accepted: answer !== null, input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens, stop_reason: response.stop_reason }))
    return NextResponse.json({
      answer: answer && { ...answer, sources: answer.sources.map(s => ({ ...s, href: s.page ? `${s.href}#page=${s.page}` : s.href })) },
    })
  } catch (err) {
    console.error('[cerca] chiamata AI fallita', err)
    return fail('La risposta automatica non funziona in questo momento. Qui sotto trovi i passaggi.', isServiceUnavailableError(err) ? 503 : 500)
  }
}
