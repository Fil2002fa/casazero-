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

/** 'Marco di Furlan Costruzioni', o quello che si sa. */
export function senderName(person: string | null, company: string | null): string | null {
  const first = person?.trim().split(/\s+/)[0]
  return first && company ? `${first} di ${company}` : first || company || null
}

type Visit = { sender: string | null; residence: string; problem: string; place: string }

/** Per sentire se può venire. Niente nome, telefono, unità o indirizzo di chi abita: servono solo a visita fissata. */
export function askMessage(m: Visit & { slots: string[] }): string {
  const when = m.slots.length === 0 ? 'Quando riesci a passare?' : `Riesci a passare ${m.slots.join(' oppure ')}?`
  return `Ciao${m.sender ? `, sono ${m.sender}` : ''}. A ${m.residence} c’è un problema (${m.place.toLowerCase()}): ${m.problem}. ${when}`
}

/** A visita fissata: quando e dove. Il nome di chi abita non serve, c'è l'unità. */
export function confirmedMessage(m: Visit & { when: string; address: string }): string {
  return `Ciao${m.sender ? `, sono ${m.sender}` : ''}. La visita è confermata: ${m.when}.\nDove: ${m.address}.\nProblema (${m.place.toLowerCase()}): ${m.problem}.\nMi confermi che ci sei?`
}
