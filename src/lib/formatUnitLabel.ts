// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function formatUnitLabel(label: string, _floor?: number | null): string {
  return label
}

/** "Unità A1" per le etichette nude, invariata se l'etichetta dice già "Unità 4". */
export function unitLabelWithPrefix(label: string): string {
  return /^unit(à|a')\s/i.test(label) ? label : `Unità ${label}`
}
