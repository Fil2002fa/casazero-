import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'
import { requireCaller } from '@/lib/require-caller'
import { isServiceUnavailableError, parseJsonResponse } from '@/lib/ai-errors'
import { hasPdfMagicBytes } from '@/lib/document-upload'
import { matchesMagicBytes } from '@/lib/resident-document-upload'
import { normalizeEmbed } from '@/lib/postgrest-embed'
import { readPdfPages } from '@/lib/pdf-text.server'
import { REPORT_MAX_BYTES, REPORT_MODEL, REPORT_SCHEMA, REPORT_SYSTEM_PROMPT, normalizeReport } from '@/lib/report-reading'
import { dayIT } from '@/lib/tickets'

// POST /api/read-report (multipart: itemId, file)
// Legge il rapporto del tecnico e PROPONE i dati del completamento.
// NESSUNA SCRITTURA: niente service client, niente insert, il file non viene
// salvato. Il completamento resta completeN3, dopo la conferma della persona.

export const runtime = 'nodejs'
export const maxDuration = 120

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

export async function POST(req: NextRequest) {
  const caller = await requireCaller('read-report', ['admin'])
  if ('error' in caller) return fail(caller.error, caller.error === 'Non autenticato' ? 401 : 403)

  const form = await req.formData().catch(() => null)
  const itemId = form?.get('itemId')
  const file = form?.get('file')
  if (typeof itemId !== 'string' || !(file instanceof File) || file.size === 0) return fail('Scegli il file del rapporto.', 400)
  if (file.size > REPORT_MAX_BYTES) return fail('Il file supera 4 MB. Prova con un PDF più leggero.', 413)

  // Come completeN3: la voce la mostra la RLS, e l'assegnazione si verifica a parte.
  const supabase = await createClient()
  const { data: item, error: itemError } = await supabase
    .from('maintenance_items').select('residence_id, maintenance_templates(title, category)').eq('id', itemId).maybeSingle()
  if (itemError) {
    console.error('[read-report] lettura voce fallita', { itemId, itemError })
    return fail('Errore tecnico, riprova.', 500)
  }
  if (!item) return fail('Manutenzione non trovata.', 404)
  const { data: assignment, error: assignmentError } = await supabase
    .from('admin_assignments').select('id').eq('profile_id', caller.userId).eq('residence_id', item.residence_id).maybeSingle()
  if (assignmentError) {
    console.error('[read-report] lettura assegnazione fallita', { itemId, assignmentError })
    return fail('Errore tecnico, riprova.', 500)
  }
  if (!assignment) return fail('Manutenzione non trovata.', 404)

  const data = await file.arrayBuffer()
  const head = new Uint8Array(data.slice(0, 12))
  const image = (['image/jpeg', 'image/png', 'image/webp'] as const).find(m => matchesMagicBytes(m, head))
  const isPdf = hasPdfMagicBytes(data)
  if (!isPdf && !image) return fail('Posso leggere solo un PDF o una foto JPG, PNG o WEBP.', 415)

  if (!process.env.ANTHROPIC_API_KEY?.trim()) {
    console.error('[read-report] ANTHROPIC_API_KEY assente o vuota')
    return fail('La lettura automatica non è attiva. Compila a mano.', 503)
  }

  // Testo per il controllo delle citazioni. Una scansione non ne ha: si legge lo
  // stesso, ma ogni dato resta "da controllare".
  const text = isPdf ? await readPdfPages(data) : null
  if (text && !text.ok && text.reason === 'encrypted') return fail('Il PDF è protetto da password. Togli la protezione o compila a mano.', 422)
  if (text && !text.ok && text.reason === 'unreadable') return fail('Il PDF non si apre. Prova con un altro file o compila a mano.', 422)
  const pages = text?.ok ? text.pages : null

  const base64 = Buffer.from(data).toString('base64')
  const template = normalizeEmbed<{ title: string; category: string }>(item.maintenance_templates)
  const today = dayIT(new Date().toISOString())
  try {
    const response = await new Anthropic().messages.create(
      {
        model: REPORT_MODEL,
        max_tokens: 2048,
        thinking: { type: 'disabled' },
        system: [{ type: 'text', text: REPORT_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
        output_config: { format: { type: 'json_schema', schema: REPORT_SCHEMA as unknown as Record<string, unknown> } },
        messages: [{
          role: 'user',
          content: [
            image
              ? { type: 'image', source: { type: 'base64', media_type: image, data: base64 } }
              : { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } },
            { type: 'text', text: `Oggi è il ${today}. La manutenzione da completare è "${template?.title ?? 'non indicata'}" (${template?.category ?? 'categoria non indicata'}). Riporta i dati del rapporto secondo lo schema.` },
          ],
        }],
      },
      { maxRetries: 1, timeout: 90_000 },
    )
    console.log('[ai-usage]', JSON.stringify({ route: 'read-report', pages: pages?.length ?? null, input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens, stop_reason: response.stop_reason }))

    const reading = normalizeReport(parseJsonResponse(response), pages, today)
    if (!reading) {
      console.error('[read-report] risposta non utilizzabile', { stop_reason: response.stop_reason })
      return fail('Non sono riuscito a leggere il rapporto. Compila a mano.', 502)
    }
    return NextResponse.json({ reading, hasText: pages !== null })
  } catch (err) {
    console.error('[read-report] chiamata AI fallita', err)
    return isServiceUnavailableError(err)
      ? fail('La lettura automatica non risponde. Riprova tra poco o compila a mano.', 503)
      : fail('Non sono riuscito a leggere il rapporto. Compila a mano.', 500)
  }
}
