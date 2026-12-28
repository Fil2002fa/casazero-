/**
 * Chi mandare: le ditte che CasaZero può proporre per una segnalazione. È un
 * suggerimento per chi segue, mai una scelta fatta da sola e mai mostrato al
 * residente. Funzioni pure, import relativi: le prova verify-tickets.mjs.
 */
import { SISTEMA_LABELS, type Sistema } from './document-classification'

export type SupplierLink = { name: string; phone: string | null; sistema: Sistema; fromDocument: boolean; documentUrl: string | null }
export type SupplierChoice = { name: string; phone: string | null; note: string; documentUrl: string | null }

// Dal più preciso al più generico: vince il primo che compare nel testo.
const WORDS: [Sistema, RegExp][] = [
  ['ascensore', /ascensor|montacarichi/],
  ['fotovoltaico', /fotovoltaic|pannell[oi] solar|inverter/],
  ['vmc', /\bvmc\b|ventilazion|ricambio d.?aria/],
  ['antincendio', /antincendio|estintor|idrant/],
  ['gas', /\bgas\b|piano cottura|fornell/],
  ['idrico_sanitario', /lavandin|rubinett|doccia|vasca|\bwc\b|water|bidet|sciacquon|scarico|\bsifone|\btub[oi]\b|perdita d.?acqua|perde acqua|acqua calda|boiler/],
  ['termico', /riscaldament|termosifon|radiator|calda?ia|pompa di calore|termostat|climatizz|condizionator/],
  ['elettrico', /elettric|\bpres[ae]\b|corrente|interruttor|\bluc[ei]\b|lampad|salvavita|citofon|videocitofon/],
  ['spurghi', /fognatur|spurg|tombin|pozzett/],
  ['coperture', /\btetto\b|grondai|lucernari|terrazz.*(perd|infiltr)/],
  ['finiture', /finestr|port[ae]\b|serrament|tapparell|persian|maniglia|piastrell|intonac|battiscopa|parquet|pavimento/],
  ['accessi', /cancell|garage|basculant|recinzion/],
]

/** Di quale impianto parla il testo, o null se non si capisce. */
export function guessSistema(text: string): Sistema | null {
  const t = text.toLowerCase()
  return WORDS.find(([, re]) => re.test(t))?.[0] ?? null
}

export function supplierNote(l: Pick<SupplierLink, 'sistema' | 'fromDocument'>): string {
  return `${SISTEMA_LABELS[l.sistema]}. ${l.fromDocument ? 'Dalla dichiarazione di conformità, letta da CasaZero' : 'Scritta da voi'}`
}

/**
 * Se per quell'impianto c'è una ditta sola la si propone. Con due o più non si
 * sceglie al posto di nessuno: restano in cima all'elenco.
 * `declined` è quella che ha detto di non poter venire.
 */
export function supplierChoices(input: { sistema: Sistema | null; here: SupplierLink[]; others: { name: string; phone: string | null }[]; declined: string | null }): {
  suggested: SupplierChoice | null
  here: SupplierChoice[]
  others: SupplierChoice[]
} {
  const choice = (l: SupplierLink): SupplierChoice => ({ name: l.name, phone: l.phone, note: supplierNote(l), documentUrl: l.documentUrl })
  const fits = input.sistema ? uniq(input.here.filter(l => l.sistema === input.sistema)) : []
  const suggested = fits.length === 1 && fits[0].name !== input.declined ? fits[0] : null
  const rest = uniq([...fits, ...input.here]).filter(l => l.name !== suggested?.name && l.name !== input.declined)
  const known = new Set(input.here.map(l => l.name))
  return {
    suggested: suggested && choice(suggested),
    here: rest.map(choice),
    others: input.others.filter(o => !known.has(o.name) && o.name !== input.declined).map(o => ({ ...o, note: '', documentUrl: null })),
  }
}

function uniq(list: SupplierLink[]): SupplierLink[] {
  return list.filter((l, i) => list.findIndex(o => o.name === l.name) === i)
}
