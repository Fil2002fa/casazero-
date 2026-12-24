/**
 * Controllo delle citazioni dell'AI: la frase indicata esiste davvero nel testo?
 * È la protezione che non dipende dal modello. Logica pura.
 */

/** Minuscole, accenti e punteggiatura via, spazi compressi: il PDF spezza le righe dove vuole. */
export function normalizeForMatch(s: string): string {
  return s
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLocaleLowerCase('it')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Almeno 3 parole o 12 caratteri: "il" si trova ovunque e non prova niente. */
export function quoteFound(quote: string, text: string): boolean {
  const q = normalizeForMatch(quote)
  if (q.length < 12 && q.split(' ').length < 3) return false
  // Uno spazio ai bordi: la citazione deve coincidere a parole intere.
  return ` ${normalizeForMatch(text)} `.includes(` ${q} `)
}

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']

/** Date scritte in italiano dentro un testo, in ISO: 18 dicembre 2026, 18/12/2026, 18.12.26, 2026-12-18. */
export function datesIn(text: string): string[] {
  const out: string[] = []
  const push = (y: number, m: number, d: number) => {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const parsed = new Date(`${iso}T00:00:00Z`)
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso) out.push(iso)
  }
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) push(Number(m[1]), Number(m[2]), Number(m[3]))
  for (const m of text.matchAll(/\b(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})\b/g)) {
    push(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1]))
  }
  for (const m of text.toLocaleLowerCase('it').matchAll(/\b(\d{1,2})°?\s+([a-z]{3,9})\.?\s+(\d{4})\b/g)) {
    const i = MESI.findIndex(x => x === m[2] || x.slice(0, 3) === m[2])
    if (i >= 0) push(Number(m[3]), i + 1, Number(m[1]))
  }
  return out
}
