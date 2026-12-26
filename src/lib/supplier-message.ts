/**
 * Il messaggio da mandare a chi va sul posto. CasaZero lo prepara soltanto: lo
 * invia una persona, dal suo WhatsApp o come preferisce. Funzioni pure.
 */

/** Cellulare italiano o numero internazionale, come lo vuole wa.me. Un fisso italiano non basta: null. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  const raw = (phone ?? '').replace(/[^\d+]/g, '').replace(/^00/, '+')
  const local = raw.replace(/^\+39/, '')
  if (/^3\d{8,9}$/.test(local)) return `39${local}`
  return /^\+(?!39)\d{8,15}$/.test(raw) ? raw.slice(1) : null
}

export function whatsappUrl(phone: string | null | undefined, text: string): string {
  return `https://wa.me/${whatsappNumber(phone) ?? ''}?text=${encodeURIComponent(text)}`
}

export function supplierMessage(m: { when: string; where: string; resident: string | null; problem: string; sender: string | null }): string {
  const problem = m.problem.trim().replace(/\s+/g, ' ')
  return [
    'Buongiorno, la visita è confermata.',
    `Quando: ${m.when}.`,
    `Dove: ${m.where}.`,
    m.resident ? `Chi c’è in casa: ${m.resident}.` : null,
    `Problema: ${problem.length > 300 ? `${problem.slice(0, 299)}…` : problem}`,
    'Mi confermate che ci siete?',
    m.sender,
  ].filter(Boolean).join('\n')
}
