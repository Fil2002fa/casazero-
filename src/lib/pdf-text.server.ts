/**
 * Testo di un PDF sul server, pagina per pagina. Stessa estrazione del browser
 * (pdf-text.ts), con la build "legacy" di pdfjs che è quella per Node. Il worker
 * si importa in modo esplicito: così finisce nel pacchetto della funzione su
 * Vercel, e pdfjs non lo cerca su disco.
 */
import { extractPdfText, type PdfjsLike, type PdfTextFailureReason } from '@/lib/pdf-text'

async function serverLoader(): Promise<PdfjsLike> {
  const g = globalThis as { pdfjsWorker?: unknown }
  // @ts-expect-error -- pdfjs-dist non pubblica i tipi del worker
  g.pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
  return (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfjsLike
}

export type PdfPage = { page: number; text: string }

/** "[pagina 3]\ntesto" → pagine. Il marcatore è quello scritto da extractPdfText. */
export function splitPages(text: string): PdfPage[] {
  const parts = text.split(/^\[pagina (\d+)\]\n/m)
  const pages: PdfPage[] = []
  for (let i = 1; i < parts.length; i += 2) {
    const body = parts[i + 1]?.trim()
    if (body) pages.push({ page: Number(parts[i]), text: body })
  }
  return pages
}

export async function readPdfPages(data: ArrayBuffer): Promise<{ ok: true; pages: PdfPage[] } | { ok: false; reason: PdfTextFailureReason }> {
  const result = await extractPdfText(data, { loader: serverLoader })
  return result.ok ? { ok: true, pages: splitPages(result.text) } : { ok: false, reason: result.reason }
}
