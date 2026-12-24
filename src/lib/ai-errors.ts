import Anthropic from '@anthropic-ai/sdk'

/** Guasto del servizio AI, mai del documento. Stessa regola di classify-document ed extract-document. */
export function isServiceUnavailableError(err: unknown): boolean {
  return (
    err instanceof Anthropic.APIConnectionError ||
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.RateLimitError ||
    err instanceof Anthropic.InternalServerError ||
    (err instanceof Anthropic.APIError && typeof err.status === 'number' && err.status >= 500)
  )
}

/** Primo blocco di testo della risposta, letto come JSON. null se non è JSON o la risposta è incompleta. */
export function parseJsonResponse(response: Anthropic.Message): unknown {
  if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') return null
  const block = response.content.find(b => b.type === 'text')
  if (!block || !('text' in block)) return null
  try {
    return JSON.parse(block.text)
  } catch {
    return null
  }
}
