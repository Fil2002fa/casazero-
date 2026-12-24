// CasaZero — verifica della scheda unità (src/lib/unit-sheet.ts).
// Uso: npm run verify:unitsheet. exit 0 = ok, 1 = caso divergente, 2 = import fallito.
import { register } from 'node:module'
register('./ts-resolve-hooks.mjs', import.meta.url)
let S
try { S = await import(new URL('../src/lib/unit-sheet.ts', import.meta.url).href) } catch (e) { console.error(e); process.exit(2) }
let failed = 0
const eq = (l, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${l}${ok ? '' : ` got ${JSON.stringify(g)} want ${JSON.stringify(w)}`}`) }
const T = '2026-12-24'
const item = (id, category, due, extra = {}) => ({ id, unit_id: 'u1', status: 'in_attesa', next_due_date: due, completion_mode: 'residente', activation_status: 'inclusa', frequency_months: 3, maintenance_templates: { title: id, category, frequency_months: 3, completion_mode: null, is_active: true }, ...extra })
const doc = (id, sistema, unit_id, extra = {}) => ({ id, title: id, category: 'tecnici', file_name: `${id}.pdf`, storage_path: `p/${id}.pdf`, file_date: null, unit_id, created_at: '2026-01-01T00:00:00Z', classification_status: 'completata', doc_type: null, sistema, classification_confidence: null, extracted_metadata: {}, extraction: null, overrides: [], ...extra })

eq('categorie → impianto', ['Ventilazione', 'Idrico', ' termico ', 'Boh', null].map(S.sistemaOfCategory), ['vmc', 'idrico_sanitario', 'termico', 'altro', 'altro'])
eq('promemoria: mai una data, anche se passata', S.sheetMaintenance(item('p', 'Termico', '2020-01-01', { completion_mode: 'promemoria' }), T), { id: 'p', title: 'p', label: 'Consigliata ogni 3 mesi', tone: 'reminder', dueISO: null })
eq('scaduta', S.sheetMaintenance(item('s', 'Termico', '2026-12-01'), T).label, 'Scaduta il 1 dic 2026')
eq('in attesa di consegna', S.sheetMaintenance(item('a', 'Termico', null), T).label, 'In attesa di consegna')
const sheet = S.buildUnitSheet({
  unitId: 'u1', today: T,
  docs: [doc('vmc', 'vmc', null), doc('asc', 'ascensore', null), doc('mio', 'termico', 'u1'), doc('ALTRUI', 'vmc', 'u2'), doc('ape', null, 'u1'), doc('ape2', null, 'u2')],
  items: [item('filtri', 'Ventilazione', '2027-06-01'), item('condotti', 'Ventilazione', '2026-12-01'), item('altra-unita', 'Elettrico', T, { unit_id: 'u2' }), item('comune', 'Ascensore', T, { unit_id: null }), item('archiviata', 'Finiture', T, { activation_status: 'archiviata' })],
})
eq('impianti presenti', sheet.systems.map(s => s.sistema), ['termico', 'vmc'])
eq('scadute prima', sheet.systems[1].maintenance.map(m => m.id), ['condotti', 'filtri'])
eq('mai documenti di un’altra unità', JSON.stringify(sheet).includes('ALTRUI') || JSON.stringify(sheet).includes('ape2'), false)
eq('il manuale dell’ascensore resta tra gli altri documenti', sheet.otherDocuments.map(d => d.storagePath).sort(), ['p/ape.pdf', 'p/asc.pdf'])
if (failed) { console.error(`${failed} casi divergenti`); process.exit(1) }
console.log('Tutti i casi ok')
