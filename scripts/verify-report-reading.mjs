// CasaZero — verifica dei controlli sul rapporto letto dall'AI (src/lib/report-reading.ts, ai-quote.ts).
// Uso: npm run verify:report. exit 0 = ok, 1 = caso divergente, 2 = import fallito.
import { register } from 'node:module'
register('./ts-resolve-hooks.mjs', import.meta.url)
let R, Q
try { R = await import(new URL('../src/lib/report-reading.ts', import.meta.url).href); Q = await import(new URL('../src/lib/ai-quote.ts', import.meta.url).href) } catch (e) { console.error(e); process.exit(2) }
let failed = 0
const eq = (l, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${l}${ok ? '' : ` got ${JSON.stringify(g)} want ${JSON.stringify(w)}`}`) }
const T = '2026-12-24'
eq('date italiane', Q.datesIn('del 18 dicembre 2026, 3/1/2027, 05.06.26, 31 feb 2026, 2026-07-01'), ['2026-07-01', '2027-01-03', '2026-06-05', '2026-12-18'])
eq('citazione spezzata dal PDF', Q.quoteFound('La fotocellula interviene in ritardo', 'xx la  Fotocellula\ninterviene in RITARDO. yy'), true)
eq('citazione inventata', Q.quoteFound('impianto a norma di legge', 'impianto in funzione'), false)
eq('citazione troppo corta', Q.quoteFound('il', 'il il il'), false)
eq('mezze parole non bastano', Q.quoteFound('sicurezza impianto ok', 'insicurezza impianto oko'), false)

const pages = [{ page: 1, text: 'Ascensori Marca Srl. Data intervento: 18 dicembre 2026. Emesso il 20/12/2026' }, { page: 2, text: 'Esito: in funzione, con osservazioni. La fotocellula interviene in ritardo, sostituire entro il 20 gennaio 2027. Prossima visita: 18 giugno 2027. Importo 240,00 euro + IVA' }]
const f = (valore, pagina, frase) => ({ valore, pagina, frase })
const base = { tipo: 'intervento', riguarda_la_voce: 'si', data_intervento: f('2026-12-18', 1, 'Data intervento: 18 dicembre 2026'), ditta: f('Ascensori Marca Srl', 1, 'Ascensori Marca Srl'), esito: f('con_osservazioni', 2, 'Esito: in funzione, con osservazioni'), prossima_data: f('2027-06-18', 2, 'Prossima visita: 18 giugno 2027'), sintesi: 'Controllo periodico.', osservazioni: [{ testo: 'Sostituire la fotocellula', entro: '2027-01-20', pagina: 1, frase: 'La fotocellula interviene in ritardo, sostituire entro il 20 gennaio 2027' }] }
const n = (x, p = pages) => R.normalizeReport({ ...base, ...x }, p, T)
const ok = n({})
eq('tutto verificato', [ok.date, ok.company, ok.outcome, ok.nextDate].map(x => x.check), ['verificato', 'verificato', 'verificato', 'verificato'])
eq('pagina sbagliata corretta', [ok.observations[0].page, ok.observations[0].due], [2, '2027-01-20'])
eq('data diversa dalla frase citata: da controllare', n({ data_intervento: f('2026-12-17', 1, 'Data intervento: 18 dicembre 2026') }).date.check, 'da_controllare')
eq('frase inventata: da controllare', n({ data_intervento: f('2026-12-18', 1, 'Lavoro svolto il 18 dicembre 2026') }).date.check, 'da_controllare')
eq('intervento nel futuro scartato', n({ data_intervento: f('2027-06-18', 2, 'Prossima visita: 18 giugno 2027') }).date, null)
eq('prossima data nel passato scartata', n({ prossima_data: f('2026-12-18', 1, 'Data intervento: 18 dicembre 2026') }).nextDate, null)
eq('scansione: niente è verificato', [n({}, null).date.check, n({}, null).observations[0].check], ['da_controllare', 'da_controllare'])
eq('scadenza non scritta nella frase: tolta', n({ osservazioni: [{ ...base.osservazioni[0], entro: '2027-02-02' }] }).observations[0].due, null)
eq('importi mai nelle note', [n({ sintesi: 'Controllo, 240,00 euro' }).summary, n({ osservazioni: [{ testo: 'Pagare 240 € + IVA', entro: null, pagina: 2, frase: 'x' }] }).observations.length, R.hasMoney(R.reportNotes(ok))], [null, 0, false])
eq('regolare con osservazioni si corregge', n({ esito: f('regolare', 2, 'Esito: in funzione, con osservazioni') }).outcome.value, 'con_osservazioni')
eq('sopralluogo: avviso', R.reportWarnings(n({ tipo: 'sopralluogo' })).length, 1)
eq('risposta malformata', [R.normalizeReport(null, pages, T), R.normalizeReport({ tipo: 'boh' }, pages, T), n({ osservazioni: 'x', ditta: 3 }).company], [null, null, null])
if (failed) { console.error(`${failed} casi divergenti`); process.exit(1) }
console.log('Tutti i casi ok')
