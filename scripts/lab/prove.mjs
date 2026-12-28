// npm run lab:prove   prova l'app intera, una persona alla volta, con Chrome o Edge
// Usa dati suoi in .lab-prove: non tocca quelli della prova a mano, che però va chiusa.
// Solo alcune prove: npm run lab:prove -- anna
// Esce con 1 se qualcosa non va. Le schermate degli errori sono in .lab-prove/errori.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DIR = '.lab-prove', OUT = path.join(ROOT, DIR), ERR = path.join(OUT, 'errori'), PHOTO = path.join(OUT, 'foto.png'), REPORT = path.join(OUT, 'rapporto-ascensore.pdf')
const START = 'http://localhost:54399', APP = 'http://localhost:3100', API = 'http://127.0.0.1:54399'
const only = process.argv.slice(2).map(s => s.toLowerCase())
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)

// ── AI finta: prova il percorso, non la qualità delle risposte ──
let aiNext = { status: 529 }
const ai = http.createServer((q, s) => { q.resume(); q.on('end', () => {
  s.setHeader('content-type', 'application/json')
  if (aiNext.status) { s.writeHead(aiNext.status); return s.end('{"type":"error","error":{"type":"overloaded_error","message":"finto"}}') }
  s.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'finto', stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(aiNext.text) }] }))
}) })
await new Promise((ok, ko) => ai.once('error', ko).listen(54398, '127.0.0.1', ok))

fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(ERR, { recursive: true })
const log = fs.createWriteStream(path.join(OUT, 'app.log'))
const lab = spawn(process.execPath, [path.join(ROOT, 'scripts/lab/start.mjs'), '--nuovo'], { cwd: ROOT, env: { ...process.env, CZ_LAB_DIR: DIR, ANTHROPIC_API_KEY: 'finta', ANTHROPIC_BASE_URL: 'http://127.0.0.1:54398' } })
let appLog = ''
for (const s of [lab.stdout, lab.stderr]) s.on('data', d => { appLog += d; log.write(d) })
console.log('Avvio l’app con dati nuovi…')
for (let i = 0; ; i++) {
  if (lab.exitCode !== null || i > 600) { console.error(appLog.slice(-3000)); console.error('L’app non è partita.'); process.exit(1) }
  if (await fetch(`${APP}/auth/login`).then(r => r.ok, () => false)) break
  await new Promise(r => setTimeout(r, 1000))
}

if (appLog.includes('uso quella lenta')) { console.error(appLog.slice(-3000)); console.error('La versione compilata non si crea: prima va corretto il codice.'); lab.kill(); process.exit(1) }

let browser
for (const channel of ['chrome', 'msedge']) try { browser = await chromium.launch({ channel, args: process.platform === 'linux' ? ['--no-sandbox'] : [] }); break } catch (e) { if (channel === 'msedge') throw e }

// Una foto vera, più grande del lato massimo, per passare dalla compressione.
{ const p = await browser.newPage({ viewport: { width: 2000, height: 1400 } }); await p.setContent('<body style="background:linear-gradient(#b8a890,#6a5a4a);height:100vh">'); await p.screenshot({ path: PHOTO }); await p.close() }

// ── Attrezzi ──
const results = []
let person = ''
async function enter(key, { phone = ['anna', 'paolo'].includes(key), at = '/' } = {}) {
  const c = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 800 }, locale: 'it-IT', timezoneId: 'Europe/Rome', acceptDownloads: true })
  c.setDefaultTimeout(12_000)
  const p = await c.newPage(); p.problems = []
  p.on('pageerror', e => p.problems.push(`errore nella pagina: ${e.message.slice(0, 200)}`))
  p.on('console', m => { if (m.type() === 'error' && !/404 \(Not Found\)|ERR_INTERNET_DISCONNECTED|status of (4|5)\d\d|\[segnalazioni\] invio fallito|Failed to fetch RSC payload|\[(classifica|estrai|bozza[^\]]*)\] /.test(m.text())) p.problems.push(m.text().slice(0, 200)) })
  if (key) { await p.goto(START); await p.locator(`a[href^="/entra/${key}"]`).click(); await p.waitForURL(['marco', 'laura'].includes(key) ? `${APP}/admin/**` : `${APP}/**`) }
  if (at !== '/' || !key) await p.goto(at.startsWith('http') ? at : APP + at)
  opened.push(p); return p
}
let opened = []
async function prova(name, fn) {
  if (only.length && !only.some(o => `${person} ${name}`.toLowerCase().includes(o))) return
  opened = []; const t = Date.now(); let error = null
  try {
    await fn()
    for (const p of opened) if (p.problems.length) throw new Error(p.problems[0])
  } catch (e) {
    error = String(e.message ?? e).split('\n').filter(l => l.trim()).slice(0, 3).join(' | ').slice(0, 330)
    const last = opened.at(-1)
    if (last) await last.screenshot({ path: path.join(ERR, `${results.length + 1}-${person}.png`), fullPage: true }).catch(() => {})
  }
  for (const p of opened) await p.context().close().catch(() => {})
  results.push({ person, name, error, ms: Date.now() - t })
  console.log(`${error ? 'NO ' : 'ok '} ${person}: ${name}${error ? `\n      ${error}` : ''}`)
  if (error && process.env.GITHUB_ACTIONS) console.log(`::error title=${person} - ${name}::${error}`)
}
const must = (c, why) => { if (!c) throw new Error(why) }
const sees = (p, t) => p.getByText(t).first().waitFor()
const text = p => p.locator('body').innerText()
async function form(p, button, { t } = {}) {
  const target = p.locator(`main button:has-text("${button}")`).first()
  if (['Risolto a distanza', 'Non serve intervenire'].includes(button) && !await target.isVisible()) await p.locator('main summary:has-text("Chiudi senza visita")').click()
  await target.click()
  // Il modulo della visita può essere già aperto: si prende quello con una riga sola di testo.
  const f = p.locator('main form:not([aria-label="Quando si va"]):not(section[aria-label="Promemoria per te"] form)').first()
  if (t) await f.locator('textarea').fill(t)
  await f.locator('button[type=submit]').click(); await f.waitFor({ state: 'detached' })
}
/** Marco fissa o propone la visita. `button` apre il modulo quando non è già in vista. */
async function visita(p, mode, slots, button) {
  if (button) await p.locator(`main button:has-text("${button}")`).first().click()
  const f = p.locator('main form[aria-label="Quando si va"]'); await f.locator(`label:has-text("${mode}")`).click()
  for (const [i, [g, a, b]] of slots.entries()) {
    if (i) await f.getByText('Aggiungi un altro orario').click()
    await f.getByLabel('Giorno').nth(i).fill(g); await f.getByLabel('Dalle', { exact: true }).nth(i).fill(a); await f.getByLabel('Alle', { exact: true }).nth(i).fill(b)
  }
  await f.locator('button[type=submit]').click(); await f.waitFor({ state: 'detached' })
}
/** Marco si scrive un promemoria, o cambia quello che c'è. */
async function ricorda(p, testo, giorno) {
  const b = p.locator('section[aria-label="Promemoria per te"]'); if (await b.getByText('Modifica').count()) await b.getByText('Modifica').click()
  await b.locator('#promemoria-testo').fill(testo); await b.getByText('Altro giorno').click(); await b.locator('input[type=date]').fill(giorno); await b.locator('button[type=submit]').click(); await b.locator('form').waitFor({ state: 'detached' }); await b.getByText(testo).waitFor()
}
const PROPONI = 'Proponi degli orari', CONCORDATO = 'Orario già concordato'
async function report(p, { place, point, what, photos = 0 }) {
  await p.goto(`${APP}/segnalazioni/nuova`)
  await p.fill('#descrizione', what); await p.getByLabel(place, { exact: true }).check(); if (point) await p.fill('#punto', point)
  if (photos) { await p.setInputFiles('input[type=file]', Array(photos).fill(PHOTO)); await p.locator(`img[alt="Foto ${photos}"]`).waitFor() }
  await p.getByText('Invia segnalazione').click(); await p.waitForURL('**inviata=1'); await sees(p, 'Cosa è successo finora')
  return p.url().split('/').pop().split('?')[0]
}
const token = (await (await fetch(`${START}/entra/anna`, { redirect: 'manual' })).headers.get('set-cookie')) ?? ''
must(token.includes('sb-127-auth-token'), 'accesso di prova non riuscito')
/** Chiamata diretta ai dati, come farebbe chi aggira l'app. */
async function api(key, q, method = 'GET', body) {
  const c = (await fetch(`${START}/entra/${key}`, { redirect: 'manual' })).headers.get('set-cookie')
  const { access_token } = JSON.parse(Buffer.from(c.split('base64-')[1].split(';')[0], 'base64url'))
  const r = await fetch(`${API}/rest/v1/${q}`, { method, headers: { authorization: `Bearer ${access_token}`, prefer: 'return=representation' }, body: body && JSON.stringify(body) })
  return r.ok ? (await r.json()).length : `negato ${r.status}`
}
const M = '/admin/residences/00000002-0000-4000-8000-000000000001', G = '/admin/residences/00000002-0000-4000-8000-000000000002'
const detail = id => `/segnalazioni/${id}`
let bagno, inviteUrl, familyUrl, adminUrl

// ══ ANNA, residente ══
person = 'Anna'
await prova('la Home mostra casa, scadenze e segnalazioni', async () => { const p = await enter('anna'); await p.locator('main:has-text("Residenza Magnolia"):has-text("Unità 1")').waitFor(); await sees(p, 'La tua casa, oggi'); await sees(p, 'Marco ti ha fatto una domanda'); for (const t of ['Manutenzioni', 'Documenti', 'Fascicolo']) await p.locator(`section[aria-label="${t}"]`).waitFor(); await sees(p, 'Segnala un problema') })
await prova('da computer ha il menu a sinistra e non la barra in basso', async () => { const p = await enter('anna', { phone: false }); const m = p.getByRole('navigation', { name: 'Menu' }); await m.waitFor(); await p.getByRole('link', { name: 'Il mio profilo' }).waitFor(); for (const n of ['Home', 'Manutenzioni', 'Documenti', 'Fascicolo', 'Segnalazioni']) must((await m.innerText()).includes(n), `manca ${n}`); must(!await p.getByRole('navigation', { name: 'Navigazione principale' }).isVisible(), 'si vedono due menu'); await m.getByText('Segnalazioni').click(); await p.waitForURL('**/segnalazioni') })
await prova('trova nel profilo i contatti del costruttore', async () => { const p = await enter('anna', { at: '/profilo' }); await p.locator('main a[href="tel:0422000000"]').waitFor(); await sees(p, 'info@furlan.test') })
await prova('segnala un problema con due foto', async () => { const p = await enter('anna'); bagno = await report(p, { place: 'Bagno', what: 'Macchia di prova vicino alla doccia', photos: 2 }); must(await p.locator('main img').count() >= 2, 'le foto non si vedono'); const w = await p.locator('main img').first().evaluate(i => i.decode().then(() => i.naturalWidth)); must(w > 0, 'la foto è rotta') })
await prova('non può inviare una segnalazione vuota', async () => { const p = await enter('anna', { at: '/segnalazioni/nuova' }); await p.getByText('Invia segnalazione').click(); await p.locator('main [role=alert]').first().waitFor(); must(p.url().endsWith('/nuova'), 'è partita vuota') })
await prova('un doppio clic crea una sola segnalazione', async () => { const p = await enter('anna', { at: '/segnalazioni/nuova' }); await p.getByLabel('Cucina', { exact: true }).check(); await p.fill('#descrizione', 'Doppio clic'); await p.getByText('Invia segnalazione').dblclick(); await p.waitForURL('**inviata=1'); await p.goto(`${APP}/segnalazioni`); must(await p.locator('main a:has-text("Doppio clic")').count() === 1, 'ne ha create due') })
await prova('senza rete vede un messaggio e non perde il testo', async () => { const p = await enter('anna', { at: '/segnalazioni/nuova' }); await p.getByLabel('Cucina', { exact: true }).check(); await p.fill('#descrizione', 'Senza rete'); await p.context().setOffline(true); await p.getByText('Invia segnalazione').click(); await p.locator('main [role=alert]').first().waitFor(); must(await p.inputValue('#descrizione') === 'Senza rete', 'testo perso'); await p.context().setOffline(false); await p.getByText('Invia segnalazione').click(); await p.waitForURL('**inviata=1') })
await prova('segnala un problema delle parti comuni', async () => { const p = await enter('anna'); await report(p, { place: 'Parti comuni', point: 'Garage', what: 'Acqua dal soffitto, posto 1' }) })
await prova('da Documenti cerca dentro i manuali', async () => { const p = await enter('anna', { at: '/documenti' }); await p.getByText('Cerca anche dentro manuali').click(); await p.waitForURL('**/cerca'); await p.locator('input[type=search]').waitFor() })
await prova('cerca e trova la pagina giusta del manuale', async () => { const p = await enter('anna', { at: '/cerca' }); await p.fill('input[type=search]', 'Come pulisco i filtri della VMC?'); await p.keyboard.press('Enter'); await sees(p, 'Dove se ne parla'); const a = p.locator('section[aria-label="Passaggi trovati"] a').first(); must((await a.getAttribute('href')).includes('#page='), 'manca la pagina'); const r = await p.request.get(APP + (await a.getAttribute('href')).split('#')[0]); must(r.ok() && r.headers()['content-type'].includes('pdf'), `il PDF non si apre (${r.status()})`) })
await prova('la risposta AI compare solo se è scritta nel documento', async () => {
  const p = await enter('anna', { at: '/cerca' }); const ask = async q => { await p.fill('input[type=search]', q); await p.keyboard.press('Enter'); await sees(p, 'Dove se ne parla'); await p.getByText('Fammi una risposta breve').click() }
  const good = { trovato: true, risposta: 'Controllali ogni 3 mesi.', fonti: [{ id: 'P1', citazione: 'Controlla i filtri ogni 3 mesi.' }] }
  aiNext = { text: good }; await ask('Come pulisco i filtri della VMC?'); await p.locator('section[aria-label="Risposta"]').waitFor()
  aiNext = { text: { ...good, risposta: 'Controllali ogni 6 mesi.' } }; await ask('filtri VMC'); await sees(p, 'non c’è una risposta sicura')
  aiNext = { status: 529 }; await ask('filtri'); await sees(p, 'non funziona in questo momento')
})
await prova('cerca una cosa che non c’è e lo legge chiaro', async () => { const p = await enter('anna', { at: '/cerca' }); await p.fill('input[type=search]', 'PAPPAGALLO'); await p.keyboard.press('Enter'); await sees(p, 'Non ho trovato niente') })
await prova('chi scrive odore di gas vede il 112', async () => { const p = await enter('anna', { at: '/cerca' }); await p.fill('input[type=search]', 'sento odore di gas'); await p.keyboard.press('Enter'); await p.locator('main a[href="tel:112"]').first().waitFor() })
await prova('apre e scarica un documento', async () => { const p = await enter('anna', { at: '/documenti' }); await p.locator('[aria-label^="Dettagli di Garanzia"]').click(); const h = await p.getByRole('link', { name: 'Apri', exact: true }).getAttribute('href'); const r = await p.request.get(new URL(h, APP).href); must(r.ok() && (await r.body()).subarray(0, 4).toString() === '%PDF', `non si apre (${r.status()})`) })
await prova('carica un documento suo e poi lo elimina', async () => {
  const p = await enter('anna', { at: '/documenti' }); await p.getByText('Aggiungi un documento tuo').click(); await p.setInputFiles('[role=dialog] input[type=file]', REPORT); await p.locator('[role=dialog]').getByText('Rapporto del tecnico').click()
  await p.locator('[role=dialog] input[type=text], [role=dialog] input:not([type])').first().fill('Ricevuta mia'); await p.getByRole('button', { name: 'Carica documento' }).click(); await p.locator('[aria-label="Dettagli di Ricevuta mia"]').waitFor()
  await p.locator('[aria-label="Dettagli di Ricevuta mia"]').click(); await p.locator('[role=dialog] button:has-text("Elimina")').first().click(); const again = p.locator('[role=dialog] button:has-text("Elimina")').last(); if (await again.isVisible().catch(() => false)) await again.click(); await p.locator('[aria-label="Dettagli di Ricevuta mia"]').waitFor({ state: 'detached' })
})
await prova('segna fatta una manutenzione con foto, resta nel fascicolo', async () => { const p = await enter('anna', { at: '/manutenzioni' }); await p.getByRole('button', { name: 'Segna come fatta' }).first().click(); await p.fill('#completion-notes', 'Fatto da Anna'); await p.setInputFiles('#completion-attachment', PHOTO); await p.getByText('Registra nel fascicolo').click(); await sees(p, 'Registrato nel fascicolo'); await p.goto(`${APP}/fascicolo`); await p.fill('input[type=search]', 'Fatto da Anna'); await sees(p, '1 intervento trovato') })
await prova('da computer vede l’anteprima del documento, anche arrivando dalla Home', async () => {
  const p = await enter('anna', { phone: false }); const l = p.locator('section[aria-label="Documenti"] a[href*="apri="]').last(); const name = (await l.innerText()).split('\n')[0].replace(/\d{1,2} \p{L}{3} \d{4}$/u, '').trim(); await l.click(); await p.waitForURL('**/documenti?apri=*'); const side = p.getByRole('complementary', { name: 'Documento scelto' }); await side.locator(`h2:has-text("${name}")`).waitFor()
  await p.locator('[aria-label^="Dettagli di Garanzia"]').click(); await side.locator('h2:has-text("Garanzia")').waitFor(); const src = await side.locator('iframe').getAttribute('src'); const r = await p.request.get(new URL(src.split('#')[0], APP).href); must(r.ok() && (await r.body()).subarray(0, 4).toString() === '%PDF', `anteprima vuota (${r.status()})`)
  await p.getByRole('button', { name: 'I tuoi', exact: true }).click(); await side.waitFor({ state: 'detached' })
})
await prova('dal telefono la Home apre subito il foglio del documento', async () => { const p = await enter('anna'); await p.locator('section[aria-label="Documenti"] a[href*="apri="]').first().click(); await p.locator('[role=dialog]').getByText('Apri', { exact: true }).waitFor(); await p.reload(); await p.locator('[role=dialog]').waitFor() })
await prova('esce dal modulo, torna e ritrova quello che ha scritto', async () => {
  const p = await enter('anna', { at: '/segnalazioni/nuova' }); const long = 'Sotto la finestra a destra del letto, dietro la tenda, nell’angolo vicino al termosifone grande che non si vede'
  await p.fill('#descrizione', 'Bozza da non perdere'); await p.getByLabel('Camera', { exact: true }).check(); await p.fill('#punto', long); must(await p.inputValue('#punto') === long, 'il punto preciso è tagliato')
  await p.locator('details summary').first().click(); await p.locator('details[open] a').click(); await p.waitForURL(/segnalazioni\/[0-9a-f-]{36}/); await p.goto(`${APP}/segnalazioni/nuova`); await sees(p, 'Abbiamo tenuto quello che avevi scritto'); must(await p.inputValue('#descrizione') === 'Bozza da non perdere' && await p.inputValue('#punto') === long && await p.getByLabel('Camera', { exact: true }).isChecked(), 'bozza persa')
  await p.getByText('Invia segnalazione').click(); await p.waitForURL('**inviata=1'); await sees(p, long); await p.goto(`${APP}/segnalazioni/nuova`); await p.waitForTimeout(500); must(await p.inputValue('#descrizione') === '' && !(await text(p)).includes('Abbiamo tenuto'), 'la bozza resta dopo l’invio')
})
await prova('apre ogni manutenzione del suo piano', async () => { const p = await enter('anna', { at: '/manutenzioni' }); const hs = [...new Set(await p.locator('a[href^="/manutenzioni/"]').evaluateAll(a => a.map(x => x.getAttribute('href'))))]; must(hs.length > 10, 'piano troppo corto'); for (const h of hs) { const r = await p.goto(APP + h); must(r.ok(), `${h} ${r.status()}`); must(await p.locator('h1').count() > 0, `${h} vuota`) } })
await prova('un indirizzo sbagliato si spiega in italiano', async () => { const p = await enter('anna', { at: '/segnalazioni/00000000-0000-4000-8000-000000000000' }); await sees(p, 'Pagina non trovata'); await p.getByText('Torna all’inizio').click(); await sees(p, 'Segnala un problema') })
await prova('apre una guida passo per passo', async () => { const p = await enter('anna', { at: '/manutenzioni' }); await p.locator('a[href^="/manutenzioni/"]:has-text("Sostituzione filtri VMC")').first().click(); await p.locator('a[href$="/guida"]').first().click(); await p.waitForURL('**/guida'); await p.waitForFunction(() => document.body.innerText.length > 300) })
await prova('un promemoria non dice mai scaduta', async () => { const p = await enter('anna', { at: '/manutenzioni' }); const bad = await p.locator('a[href^="/manutenzioni/"]:has-text("Consigliata")').evaluateAll(a => a.filter(x => /scadut|scadenza/i.test(x.innerText)).length); must(bad === 0, `${bad} promemoria con scadenza`) })
await prova('scarica il fascicolo in PDF', async () => { const p = await enter('anna', { at: '/fascicolo' }); await p.getByText('Esporta il fascicolo in PDF').click(); const d = p.waitForEvent('download'); await p.getByText('Scarica il fascicolo PDF').click(); const f = await (await d).path(); must(fs.readFileSync(f).subarray(0, 4).toString() === '%PDF', 'non è un PDF') })
await prova('cambia il suo nome', async () => { const p = await enter('anna', { at: '/profilo/dati-personali' }); await p.getByText('Modifica dati personali').click(); await p.fill('#resident-name', 'Anna Zanon Prova'); await p.locator('button:has-text("Salva")').first().click(); await p.waitForTimeout(1200); await p.reload(); await p.locator('main').getByText('Anna Zanon Prova').first().waitFor() })
await prova('cambia le notifiche e la scelta resta', async () => { const p = await enter('anna', { at: '/profilo' }); const b = p.locator('button:has-text("Manutenzioni consigliate"), [role=switch][aria-label*="consigliate"]').first(); const st = () => b.evaluate(e => (e.getAttribute('aria-checked') ?? e.getAttribute('aria-pressed') ?? e.querySelector('[aria-checked]')?.getAttribute('aria-checked'))); const a = await st(); await b.click(); await p.waitForTimeout(1500); await p.reload(); must(a !== null && a !== await st(), `prima ${a}, dopo ${await st()}`) })
await prova('invita un familiare', async () => { const p = await enter('anna', { at: '/profilo' }); await p.getByText('Genera invito familiare').click(); await p.locator('[role=dialog]').waitFor(); familyUrl = (await p.locator('[role=dialog]').innerHTML()).match(/https?:\/\/[^"'<\s]+\/welcome\/[\w-]+/)?.[0]; must(familyUrl, 'il link non si vede') })
await prova('revoca un invito familiare', async () => { const p = await enter('anna', { at: '/profilo' }); await p.getByText('Genera invito familiare').click(); await p.locator('[role=dialog]').waitFor(); const u = (await p.locator('[role=dialog]').innerHTML()).match(/https?:\/\/[^"'<\s]+\/welcome\/[\w-]+/)[0]; await p.locator('[role=dialog]').getByText('Revoca invito').click(); await p.waitForTimeout(500); await p.locator('[role=dialog] button:has-text("Revoca")').last().click(); await p.locator('[role=dialog]').waitFor({ state: 'detached' }); await p.goto(u); await p.waitForTimeout(800); must(!await p.locator('button:has-text("Google")').count() && /non|revocat|scadut/i.test(await text(p)), 'il link vale ancora') })
await prova('non entra nelle pagine dell’impresa', async () => { const p = await enter('anna'); for (const u of ['/admin/residences', '/admin/segnalazioni', M]) { await p.goto(APP + u); await p.waitForURL(x => !x.pathname.startsWith('/admin')).catch(() => { throw new Error(`entra in ${u}`) }); must(!(await text(p)).includes('Glicine'), `vede dati in ${u}`) } })

await prova('nessuna pagina esce di lato, dal telefono piccolo allo schermo grande', async () => {
  const wide = async (p, who, urls) => { for (const w of [320, 390, 768, 1024, 1440, 1920]) { await p.setViewportSize({ width: w, height: 900 }); for (const u of urls) { await p.goto(APP + u); await p.waitForLoadState('networkidle').catch(() => {}); const n = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); must(n <= 0, `${who} ${u} a ${w}: esce di ${n}`) } } }
  await wide(await enter('anna', { phone: false }), 'anna', ['/', '/documenti', '/manutenzioni', '/fascicolo', '/profilo', '/segnalazioni', '/segnalazioni/nuova', '/cerca', detail(bagno)])
  await wide(await enter('marco', { phone: false }), 'marco', ['/admin/segnalazioni', '/admin/segnalazioni/nuova', `/admin${detail(bagno)}`, '/admin/residences', '/admin/fornitori', M])
})
await prova('i nomi nella barra in basso ci sono in ogni pagina, anche su un telefono piccolo', async () => {
  const p = await enter('anna'); await p.setViewportSize({ width: 320, height: 640 })
  for (const u of ['/', '/documenti', '/manutenzioni', '/fascicolo', '/profilo', '/segnalazioni', '/segnalazioni/nuova', '/cerca', detail(bagno)]) {
    await p.goto(APP + u); const bar = p.getByRole('navigation', { name: 'Navigazione principale' }); await bar.waitFor()
    must((await bar.innerText()).split(/\s+/).filter(Boolean).join(' ') === 'Home Documenti Manutenzioni Fascicolo Profilo', `nomi mancanti in ${u}`); must(await bar.locator('[aria-current]').count() === 1, `voce attiva sbagliata in ${u}`)
    const boxes = await bar.locator('a').evaluateAll(l => l.map(a => { const r = document.createRange(); r.selectNodeContents(a); const b = r.getBoundingClientRect(); return [b.left, b.right] })); must(boxes[0][0] >= 0 && boxes[4][1] <= 320 && boxes.every((b, i) => !i || b[0] >= boxes[i - 1][1]), `nomi sovrapposti in ${u}`)
  }
})

// ══ PAOLO, l'altro residente ══
person = 'Paolo'
await prova('non vede la segnalazione di Anna', async () => { const p = await enter('paolo', { at: `/segnalazioni/${bagno}` }); await p.waitForTimeout(800); must(!(await text(p)).includes('Macchia di prova'), 'la vede') })
await prova('non trova i documenti di Anna, trova i suoi', async () => { const p = await enter('paolo', { at: '/cerca' }); await p.fill('input[type=search]', 'PAPPAGALLO'); await p.keyboard.press('Enter'); await sees(p, 'Dove se ne parla'); await p.goto(`${APP}/documenti`); await p.waitForTimeout(600); must(!(await text(p)).includes('DM 37/08'), 'vede la dichiarazione di Anna') })
await prova('da computer la manutenzione si apre accanto all’elenco e si registra lì', async () => {
  const p = await enter('paolo', { at: '/manutenzioni', phone: false }); await p.locator('a[aria-current=true][href^="/manutenzioni/"]').waitFor()
  await p.locator('a[href^="/manutenzioni/"]:has-text("Sostituzione filtri VMC")').click(); await p.waitForURL('**/manutenzioni/*-*'); await p.locator('h1:has-text("Sostituzione filtri VMC")').waitFor(); await p.getByPlaceholder('Cerca una manutenzione').waitFor()
  await p.getByRole('button', { name: 'Parti comuni' }).click(); await p.locator('h1:has-text("Pulizia e controllo grondaie")').waitFor(); await p.fill('input[type=search]', 'zzzz'); await sees(p, 'Nessun risultato'); must(!await p.locator('h1:has-text("grondaie")').isVisible(), 'resta il dettaglio di prima'); await p.getByText('Mostra tutte le voci').click()
  await p.locator('a[href^="/manutenzioni/"]:has-text("lubrificazione serramenti")').click(); await p.locator('h1:has-text("lubrificazione serramenti")').waitFor(); await p.getByRole('button', { name: 'Segna come fatta' }).locator('visible=true').click(); must(await p.locator('[role=dialog]').count() === 0, 'si apre una finestra'); await p.fill('#completion-notes', 'Fatto da computer'); await p.getByText('Registra nel fascicolo').click(); await sees(p, 'Registrato nel fascicolo'); await p.locator('#storico-interventi:has-text("Fatto da computer")').waitFor()
})
await prova('segnala anche lui il garage', async () => { const p = await enter('paolo'); await report(p, { place: 'Parti comuni', point: 'Garage', what: 'Gocciola sul posto 2, nota di Paolo' }) })
await prova('dai dati diretti non legge e non scrive cose altrui', async () => { must(await api('paolo', `tickets?id=eq.${bagno}&select=*`) === 0, 'legge la segnalazione di Anna'); must(String(await api('paolo', `tickets?id=eq.${bagno}`, 'PATCH', { reply: 'x' })).startsWith('negato'), 'scrive'); must(String(await api('paolo', 'document_texts?select=*')).startsWith('negato'), 'legge i testi') })

// ══ MARCO, impresa ══
person = 'Marco'
const open = async (p, what) => { await p.goto(`${APP}/admin/segnalazioni`); await p.locator(`main table a:has-text("${what}")`).first().click(); await sees(p, 'Cosa è successo finora') }
await prova('vede la segnalazione di Anna con le foto', async () => { const p = await enter('marco'); await open(p, 'Macchia di prova'); must(await p.locator('main img').count() >= 2, 'foto assenti') })
await prova('la prende in carico e trova la ditta giusta senza indicare l’impianto', async () => { const p = await enter('marco'); await open(p, 'Macchia di prova'); await p.getByText('Prendi in carico').click(); await p.getByText('Prendi in carico').waitFor({ state: 'detached' }); must(await p.locator('#sistema').count() === 0, 'chiede ancora l’impianto'); must(!/333 0000003|anna@prova/.test(await p.content()), 'vede telefono o email di Anna') })
await prova('un promemoria solo, che Anna non può leggere nemmeno dai dati', async () => {
  const p = await enter('marco'); await open(p, 'Macchia di prova'); await ricorda(p, 'Chiamare il magazzino', day(2))
  await ricorda(p, 'Sentire Rossi', day(0)); must(await p.getByText('Salva il promemoria').count() === 0, 'se ne può mettere un secondo')
  const l = await enter('marco', { at: '/admin/segnalazioni' }); const row = l.locator('table[aria-label="Da fare oggi"] tr:has-text("Macchia di prova")'); await row.locator('td').last().getByText('Oggi').waitFor(); must((await row.locator('td').last().innerText()).includes('Sentire Rossi') && (await row.locator('td').nth(1).innerText()) === 'Manca il giorno della visita', 'il promemoria copre lo stato')
  must(await api('marco', `ticket_reminders?ticket_id=eq.${bagno}`) === 1, 'non è uno solo'); must(await api('anna', `ticket_reminders?ticket_id=eq.${bagno}`) === 0, 'Anna legge il promemoria')
  must(await api('anna', `ticket_events?ticket_id=eq.${bagno}&internal=is.true`) === 0, 'Anna legge gli eventi interni'); must(await api('marco', `ticket_events?ticket_id=eq.${bagno}&internal=is.true`) >= 2, 'Marco non li vede')
  const a = await enter('anna', { at: detail(bagno) }); must(!/magazzino|Sentire Rossi/.test(await a.content()), 'Anna lo vede nella pagina')
  await p.locator('button:text-is("Fatto")').click(); await p.getByText('Salva il promemoria').waitFor()
})
await prova('la ditta resta un appunto di Marco, Anna non la vede nemmeno dai dati', async () => {
  const p = await enter('marco'); await open(p, 'Macchia di prova'); const box = p.locator('section[aria-label="Chi ci va"]'); await box.getByText(/Scegli chi ci va|Un’altra ditta/).click(); await box.getByLabel('Scegli Rossi Impianti (prova)').click(); await box.getByText('0422 111111').waitFor(); await box.getByText('Avvisala tu').waitFor()
  must(await box.locator('a[href^="tel:"], a[href*="wa.me"]').count() === 0 && !/WhatsApp|Chiama|Cosa ti ha detto|Facoltativo/.test(await box.innerText()), 'propone di avvisare la ditta'); await box.getByText('Cambia', { exact: true }).click()
  await p.getByText('Nuova ditta').click(); await p.fill('#ditta-nome', 'Idraulica Segreta'); await p.fill('#ditta-telefono', '333 1234567'); await p.getByText('Usa questa ditta').click(); await sees(p, 'Idraulica Segreta'); await sees(p, '333 1234567')
  const a = await enter('anna', { at: detail(bagno) }); await sees(a, 'Presa in carico'); must(!/Idraulica Segreta|Rossi Impianti/.test(await a.content()), 'Anna vede la ditta')
  must(await api('anna', `ticket_desk?ticket_id=eq.${bagno}`) === 0, 'Anna legge la ditta dai dati'); must(await api('anna', `ticket_events?ticket_id=eq.${bagno}&event_type=eq.incaricato`) === 0, 'Anna legge gli eventi della ditta'); must(await api('marco', `ticket_desk?ticket_id=eq.${bagno}`) === 1, 'Marco non la legge')
})
await prova('una domanda, Anna risponde con una foto, Marco la trova in cima', async () => {
  const p = await enter('marco'); await open(p, 'Macchia di prova'); await form(p, 'Chiedi ad Anna', { t: 'La macchia si allarga?' }); await sees(p, 'Aspetti la risposta di Anna')
  const a = await enter('anna'); await sees(a, 'Marco ti ha fatto una domanda'); await a.goto(APP + detail(bagno)); must(await a.getByRole('button', { name: 'Rispondi', exact: true }).isDisabled(), 'si può rispondere vuoto')
  await a.fill('#risposta', 'Sì, un poco ogni giorno'); await a.setInputFiles('main input[type=file]', PHOTO); await a.locator('img[alt="Foto 1"]').waitFor(); await a.getByRole('button', { name: 'Rispondi', exact: true }).click(); await sees(a, 'Risposta inviata'); must(await a.locator('#risposta').count() === 0, 'la domanda è ancora lì')
  await p.goto(`${APP}/admin/segnalazioni`); await p.locator('main table[aria-label="Da fare oggi"] tr:has-text("Anna ha risposto")').first().waitFor(); await open(p, 'Macchia di prova'); await sees(p, 'Avevi chiesto: La macchia si allarga?'); const im = p.locator('section[aria-label="Novità dal residente"] img'); must(await im.count() === 1, 'manca la foto della risposta')
  await p.getByText('Ho visto').click(); await im.waitFor({ state: 'detached' })
  await form(p, 'Chiedi ad Anna', { t: 'Puoi chiudere il rubinetto?' }); await a.reload(); await a.getByText('Non riesco a farlo').click(); await sees(a, 'Risposta inviata'); await p.reload(); await sees(p, 'Non riesce a farlo'); await p.getByText('Ho visto').click(); await p.getByText('Ho visto').waitFor({ state: 'detached' })
})
await prova('risponde a una domanda cambiata nel frattempo: viene avvisata', async () => {
  const n = await enter('anna'); const id = await report(n, { place: 'Soggiorno', what: 'Domanda che cambia' }); const p = await enter('marco'); await open(p, 'Domanda che cambia'); await form(p, 'Chiedi ad Anna', { t: 'Prima domanda?' }); await n.goto(APP + detail(id)); await n.fill('#risposta', 'Risposta alla prima')
  await form(p, 'Cambia la domanda', { t: 'Seconda domanda?' }); await n.getByRole('button', { name: 'Rispondi', exact: true }).click(); await sees(n, 'La situazione è cambiata'); must(await n.inputValue('#risposta') === 'Risposta alla prima', 'testo perso')
})
await prova('propone tre orari, Anna ne sceglie uno', async () => {
  const p = await enter('marco'); await open(p, 'Macchia di prova'); await visita(p, PROPONI, [[day(4), '09:00', '11:00'], [day(5), '14:00', '16:00'], [day(5), '18:00', '20:00']]); await sees(p, 'Aspetti la scelta di Anna'); await p.locator('main summary:has-text("Chiudi senza visita")').click(); await sees(p, 'C’è una proposta di orario aperta')
  const a = await enter('anna'); await sees(a, 'Scegli un orario entro'); await a.goto(APP + detail(bagno)); must(await a.locator('input[name=slot]').count() === 3, 'non sono tre'); await a.locator('label:has-text("dalle 14 alle 16")').click(); await a.getByText('Conferma questo orario').click(); await sees(a, 'Visita confermata'); await sees(a, 'Viene un tecnico incaricato da Furlan')
  await p.reload(); await sees(p, 'Visita confermata'); await sees(p, 'Idraulica Segreta')
})
await prova('una pagina vecchia non annulla la scelta di Anna', async () => {
  const p = await enter('marco'), v = await enter('marco'); await open(p, 'Senza rete'); await visita(p, PROPONI, [[day(4), '09:00', '11:00']]); await v.goto(p.url()); await v.getByText('Ritira la proposta').waitFor()
  const a = await enter('anna', { at: detail(p.url().split('/').pop()) }); await a.locator('input[name=slot]').check(); await a.getByText('Conferma questo orario').click(); await sees(a, 'Visita confermata'); await v.getByText('Ritira la proposta').click(); await sees(v, 'Lo stato è cambiato nel frattempo')
})
await prova('Anna chiede un altro orario: la visita resta finché Marco non conferma', async () => {
  const a = await enter('anna', { at: detail(bagno) }); const ask = async (g, x, y) => { await a.getByRole('link', { name: 'Chiedi un altro orario' }).click(); await a.waitForURL('**/orario'); must(await a.locator('main form button[type=submit]').isDisabled(), 'si invia senza cambiare'); await a.getByLabel('Giorno').fill(g); await a.getByLabel('Dalle', { exact: true }).fill(x); await a.getByLabel('Alle', { exact: true }).fill(y); await a.getByText('Chiedi il cambio').click(); await sees(a, 'Cambio richiesto') }
  await ask(day(6), '15:00', '17:30'); await a.locator('section[aria-label="Visita"]:has-text("dalle 14 alle 16")').waitFor()
  const p = await enter('marco', { at: '/admin/segnalazioni' }); await sees(p, 'Anna chiede un altro orario'); await open(p, 'Macchia di prova'); await p.getByText('Tieni quello di prima').click(); await p.getByText('Tieni quello di prima').waitFor({ state: 'detached' }); await a.reload(); await sees(a, 'Cambio di orario non possibile'); await a.locator('section[aria-label="Visita"]:has-text("dalle 14 alle 16")').waitFor()
  await ask(day(6), '15:00', '17:30'); await p.reload(); await p.getByText('Conferma il nuovo orario').click(); await p.getByText('Conferma il nuovo orario').waitFor({ state: 'detached' }); await a.reload(); await a.locator('section[aria-label="Visita"]:has-text("dalle 15 alle 17:30")').waitFor()
})
await prova('nessun orario va bene: Anna ne propone uno, poi Marco scrive quello concordato', async () => {
  const p = await enter('marco'); await open(p, 'Macchia di prova'); await form(p, 'Annulla la visita', { t: 'Tecnico malato' }); await visita(p, PROPONI, [[day(7), '09:00', '11:00']])
  const a = await enter('anna', { at: detail(bagno) }); await a.getByText('Nessuno di questi va bene').click(); await a.waitForURL('**/orario'); await a.getByLabel('Giorno').fill(day(8)); await a.getByText('Invia la richiesta').click(); await sees(a, 'Non è ancora confermato')
  await p.reload(); await sees(p, 'Anna chiede un altro orario'); await visita(p, CONCORDATO, [[day(0), '00:01', '00:02']], 'Proponi altri orari'); await sees(p, 'Com’è andata la visita?')
})
await prova('visita saltata e lavoro a metà lasciano aperta la segnalazione', async () => {
  const a = await enter('anna', { at: detail(bagno) }); await a.getByText('Il tecnico non è arrivato').click(); await a.getByText('Sì, non è arrivato').click(); await sees(a, 'Visita da riprogrammare')
  const p = await enter('marco'); await open(p, 'Macchia di prova'); await sees(p, 'Visita da riprogrammare'); await visita(p, CONCORDATO, [[day(0), '00:01', '00:02']]); await sees(p, 'Com’è andata la visita?'); await form(p, 'Serve un’altra visita', { t: 'Va ordinato il sifone' }); await sees(p, 'Quando si va?'); await sees(p, 'Va ordinato il sifone')
})
await prova('la segna risolta, Anna la riapre anche senza spiegare, poi conferma', async () => {
  const m = await enter('marco'), a = await enter('anna'); await open(m, 'Macchia di prova'); await form(m, 'Risolto a distanza', { t: 'Rifatto il silicone' })
  await a.goto(APP + detail(bagno)); await sees(a, 'Il problema è risolto?'); await a.getByText('No, c’è ancora').click(); await a.locator('button:has-text("Riapri")').click(); await sees(a, 'Segnalazione riaperta')
  await a.getByRole('button', { name: 'Aggiungi un aggiornamento' }).click(); await a.fill('#aggiornamento', 'È ancora umida in basso'); await a.locator('main form button[type=submit]').click(); await sees(a, 'Aggiornamento inviato')
  await m.goto(`${APP}/admin/segnalazioni`); await sees(m, 'Anna ha aggiunto un aggiornamento'); await open(m, 'Macchia di prova'); await sees(m, 'Intervento precedente: Rifatto il silicone'); await sees(m, 'È ancora umida in basso')
  await form(m, 'Risolto a distanza', { t: 'Cambiato lo scarico' }); await a.reload(); await a.getByText('Sì, risolto').click(); await sees(a, 'Risolta e confermata')
})
await prova('il lavoro è già fatto: si chiude anche prima della visita', async () => {
  const p = await enter('marco'); await open(p, 'Senza rete'); await sees(p, 'Visita confermata'); await form(p, 'Il lavoro è stato fatto', { t: 'Passati prima, tutto a posto' }); const id = p.url().split('/').pop(); const a = await enter('anna', { at: detail(id) }); await sees(a, 'Il problema è risolto?'); await sees(a, 'Passati prima')
})
await prova('cambia gli orari trovando già quelli proposti', async () => {
  const a = await enter('anna'); await report(a, { place: 'Camera', what: 'Orari da correggere' }); const p = await enter('marco'); await open(p, 'Orari da correggere'); 
  await visita(p, PROPONI, [[day(4), '09:00', '11:00'], [day(5), '14:00', '16:00']]); await p.locator('main button:has-text("Cambia gli orari")').click()
  must(await p.getByLabel('Giorno').nth(0).inputValue() === day(4) && await p.getByLabel('Dalle', { exact: true }).nth(1).inputValue() === '14:00', 'non sono compilati')
})
await prova('dalla scheda della casa apre la consegna e una segnalazione già compilata', async () => {
  const p = await enter('marco', { at: `${M}/units` }); await p.getByRole('link', { name: /^Apri la scheda di Unità 2/ }).click(); await sees(p, 'Chi ci abita'); await sees(p, 'Non risulta ancora niente su')
  await p.locator('main button:has-text("Modifica data di consegna")').click(); await p.locator('[role=dialog] #delivery-date').waitFor(); await p.keyboard.press('Escape')
  await p.locator('main a:has-text("Nuova segnalazione")').click(); await p.waitForURL('**/nuova?unita=*'); must(await p.locator('#unita option:checked').innerText() === 'Unità 2', 'unità non scelta')
})
await prova('dai dati nessuno cambia lo stato da solo', async () => {
  const p = await enter('marco'); await open(p, 'Orari da correggere'); const id = p.url().split('/').pop()
  must(String(await api('anna', `tickets?id=eq.${id}`, 'PATCH', { status: 'risolta' })).startsWith('negato'), 'Anna scrive'); must(String(await api('marco', `tickets?id=eq.${id}`, 'PATCH', { status: 'risolta' })).startsWith('negato'), 'Marco scrive')
})
await prova('rifiuta una richiesta solo con un motivo', async () => { const p = await enter('marco'); await open(p, 'Doppio clic'); await p.getByText('Prendi in carico').click(); await p.locator('main summary:has-text("Chiudi senza visita")').click(); await p.locator('main button:has-text("Non serve intervenire")').click(); const f = p.locator('main details form'); await f.locator('button[type=submit]').click(); await p.locator('main [role=alert]').first().waitFor(); await f.locator('textarea, input').first().fill('Prova di rifiuto'); await f.locator('button[type=submit]').click(); await f.waitFor({ state: 'detached' }); await sees(p, 'Prova di rifiuto') })
await prova('registra una richiesta arrivata al telefono', async () => { const p = await enter('marco', { at: '/admin/segnalazioni/nuova' }); await p.selectOption('#residenza', { label: 'Residenza Magnolia' }); await p.selectOption('#unita', { label: 'Unità 2' }); await p.selectOption('#luogo', 'Camera'); await p.fill('#cosa', 'Telefonata di Paolo'); await p.locator('button:has-text("Registra")').click(); await sees(p, 'raccontato a voce'); const r = await enter('paolo', { at: '/segnalazioni' }); await sees(r, 'Telefonata di Paolo') })
await prova('due schede insieme: la seconda viene avvisata', async () => { const n = await enter('anna'); await report(n, { place: 'Altro', point: 'Corridoio', what: 'Due schede aperte' }); const a = await enter('marco'), b = await enter('marco'); await open(a, 'Due schede aperte'); await b.goto(a.url()); await b.getByText('Prendi in carico').waitFor(); await a.getByText('Prendi in carico').click(); await a.getByText('Prendi in carico').waitFor({ state: 'detached' }); await b.getByText('Prendi in carico').click(); await sees(b, 'Lo stato è cambiato nel frattempo') })
await prova('apre la scheda di un’unità', async () => { const p = await enter('marco', { at: M }); await p.locator('tbody tr:has-text("Unità 1")').click(); await sees(p, 'Chi ci abita'); must(!(await text(p)).includes('Ricevuta mia'), 'vede i documenti privati di Anna') })
await prova('crea una residenza nuova', async () => { const p = await enter('marco', { at: '/admin/residences/new' }); await p.fill('[name=name]', 'Residenza Tiglio'); await p.fill('[name=address]', 'Via Nuova 5, Treviso'); await p.fill('[name=delivery_date]', day(-30)); await p.locator('main button:visible:has-text("Avanti")').click(); await p.locator('main label:visible:has-text("Ascensore")').first().click(); await p.locator('main button:visible:has-text("Avanti")').click(); for (const n of (await p.locator('main input[type=number]:visible').all()).slice(0, 2)) await n.fill('2'); await p.locator('main button:visible:has-text("Genera")').first().click(); await p.locator('main button:visible:has-text("Crea residenza")').click(); await p.waitForURL(u => !u.pathname.endsWith('/new')); await p.goto(`${APP}/admin/residences`); await sees(p, 'Residenza Tiglio') })
await prova('aggiunge un’unità', async () => { const p = await enter('marco', { at: `${G}/units` }); await p.locator('main button:has-text("Aggiungi")').click(); await p.getByPlaceholder('Etichetta').fill('Unità 9'); await p.locator('button:text-is("Crea")').click(); await sees(p, 'Unità 9') })
await prova('genera l’invito per un residente', async () => { const p = await enter('marco', { at: `${M}/units` }); await p.getByText('Unità 3', { exact: true }).click(); await p.locator('button:has-text("Genera invito")').click(); const l = p.getByText(/\/welcome\//).first(); await l.waitFor(); inviteUrl = (await l.innerText()).trim(); must(/^http/.test(inviteUrl), inviteUrl) })
await prova('cambia la data di consegna', async () => { const p = await enter('marco', { at: `${M}/units` }); await p.getByText('Unità 4', { exact: true }).click(); await p.getByText('Modifica data di consegna').click(); await p.fill('#delivery-date', day(-60)); await p.getByRole('button', { name: 'Salva nuova data' }).click(); await p.locator('#delivery-date').waitFor({ state: 'detached' }) })
await prova('carica un documento', async () => { const p = await enter('marco', { at: `${M}/documenti` }); aiNext = { status: 529 }; await p.locator('main button:has-text("Carica documenti")').click(); await p.setInputFiles('input[type=file]', REPORT); await p.getByRole('button', { name: /^Carica( \d+.*)?$/ }).last().click(); await p.waitForTimeout(6000); await p.reload(); await p.locator('#documenti-tab-tutti').click(); await sees(p, /rapporto-ascensore/i) })
await prova('apre l’anteprima e poi elimina il documento', async () => { const p = await enter('marco', { at: `${M}/documenti` }); await p.locator('#documenti-tab-tutti').click(); await p.locator('[aria-label^="Elimina rapporto-ascensore" i]').first().click(); await p.locator('button:has-text("Elimina")').last().click(); await p.waitForTimeout(2000); await p.reload(); await p.locator('#documenti-tab-tutti').click(); await sees(p, 'Garanzia serramenti'); must(!/rapporto-ascensore/i.test(await text(p)), 'c’è ancora') })
await prova('scarica l’Excel dei documenti', async () => { const p = await enter('marco', { at: `${M}/documenti` }); const d = p.waitForEvent('download'); await p.getByText('Esporta Excel').click(); const f = await (await d).path(); must(fs.readFileSync(f).subarray(0, 2).toString() === 'PK', 'non è un Excel') })
await prova('scarica più documenti in ZIP', async () => { const p = await enter('marco', { at: `${M}/documenti` }); await p.locator('#documenti-tab-tutti').click(); await p.locator('[aria-label="Seleziona Garanzia serramenti"]').check(); await p.locator('[aria-label="Seleziona Manuale ventilazione VMC"]').check(); const d = p.waitForEvent('download'); await p.getByText('Scarica in ZIP').click(); const f = await (await d).path(); must(fs.statSync(f).size > 2000, 'ZIP vuoto') })
await prova('segna un documento comune non applicabile', async () => { const p = await enter('marco', { at: `${M}/documenti` }); await p.locator('#documenti-tab-parti-comuni').click(); await p.locator('[aria-label^="Segna non applicabile: Elaborati"]').click(); await p.locator('textarea[id^="note-"]').fill('Edificio piccolo'); await p.locator('main button:has-text("Conferma"), main button:has-text("Salva")').first().click(); await p.waitForTimeout(1500); await p.reload(); await p.locator('#documenti-tab-parti-comuni').click(); must(await p.locator('[aria-label^="Segna non applicabile: Elaborati"]').count() === 0, 'non è rimasto') })
await prova('aggiunge un fornitore e lo collega a un lavoro', async () => { const p = await enter('marco', { at: '/admin/fornitori' }); await p.locator('main button:has-text("Aggiungi")').click(); await p.fill('[name=name]', 'Fornitore Nuovo'); await p.fill('[name=phone]', '0422 999999'); await p.selectOption('[name=residence_id]', { label: 'Residenza Glicine' }); const s = p.locator('[name=sistema]'); if (await s.count()) await s.selectOption({ label: 'Impianto termico' }); await p.locator('button:text-is("Salva")').click(); await sees(p, 'Fornitore Nuovo') })
await prova('conferma una ditta letta da un documento', async () => { const p = await enter('marco', { at: `${M}/fornitori` }); await p.getByLabel('Conferma Sole Energia (prova)').click(); await p.getByLabel('Conferma Sole Energia (prova)').waitFor({ state: 'detached' }); await sees(p, 'Sole Energia (prova)') })
await prova('configura una manutenzione', async () => { const p = await enter('marco', { at: `${M}/manutenzioni` }); await p.locator('button:text-is("Configura")').click(); await p.locator('main button:has-text("Verifica linee vita")').click(); await p.fill('#cfg-warranty', '2 anni dalla posa'); await p.locator('button:text-is("Salva")').click(); await p.waitForTimeout(2000); await p.reload(); await p.locator('button:text-is("Configura")').click(); await p.locator('main button:has-text("Verifica linee vita")').click(); must(await p.inputValue('#cfg-warranty') === '2 anni dalla posa', 'non è rimasto') })
await prova('invita un amministratore per una residenza', async () => { const p = await enter('marco', { at: G }); await p.locator('button:has-text("Invita amministratore")').click(); await p.getByRole('button', { name: 'Genera invito' }).click(); await p.getByText(/\/welcome\//).first().waitFor(); adminUrl = (await p.locator('body').innerHTML()).match(/https?:\/\/[^"'<\s]+\/welcome\/[\w-]+/)?.[0]; must(adminUrl, `link non visto: ${(await p.locator('[role=dialog]').allInnerTexts()).join(' ').slice(0, 150)}`) })
await prova('mette la foto della residenza e Anna la vede', async () => { const p = await enter('marco', { at: M }); await p.waitForTimeout(800); await p.setInputFiles('input[name=photo]', PHOTO); await p.getByText('Salva foto').click(); await p.waitForTimeout(2500); const a = await enter('anna'); await a.waitForTimeout(1500); must(await a.evaluate(() => [...document.images].some(i => i.naturalWidth > 60)), 'Anna non la vede') })
await prova('cambia il nome dell’impresa e le notifiche', async () => { const p = await enter('marco', { at: '/admin/settings' }); await p.fill('#builder-name', 'Furlan Costruzioni (prova 2)'); await p.getByText('Salva identità').click(); await p.waitForTimeout(1500); await p.reload(); must(await p.inputValue('#builder-name') === 'Furlan Costruzioni (prova 2)', 'nome non salvato'); await p.getByText('Notifiche ricevute').first().click(); const s = p.locator('main [role=switch]').first(); const a = await s.getAttribute('aria-checked'); await s.click(); await p.waitForTimeout(1500); await p.reload(); await p.getByText('Notifiche ricevute').first().click(); must(a !== await p.locator('main [role=switch]').first().getAttribute('aria-checked'), 'notifica non salvata') })
await prova('scarica il fascicolo della residenza', async () => { const p = await enter('marco', { at: `${M}/fascicolo` }); const h = await p.getByText('Scarica fascicolo').getAttribute('href').catch(() => null) ?? await p.locator('a:has-text("Scarica fascicolo")').getAttribute('href'); const r = await p.request.get(new URL(h, APP).href); must(r.ok() && (await r.body()).subarray(0, 4).toString() === '%PDF', `${r.status()}`) })
await prova('non può scrivere nel fascicolo dai dati diretti', async () => { const n = await api('marco', 'completions?select=*'); must(n >= 1, 'non vede il completamento di Anna'); const d = await api('marco', 'completions?completed_at=gte.2000-01-01', 'DELETE'); must(d === 0 || String(d).startsWith('negato'), `cancellati ${d}`); must(await api('marco', 'completions?select=*') === n, 'il fascicolo è cambiato') })

person = 'Marco'
await prova('cambia nome a un’unità', async () => { const p = await enter('marco', { at: `${G}/units` }); await p.getByText('Unità 9', { exact: true }).click(); await p.getByRole('button', { name: 'Rinomina Unità 9', exact: true }).click(); await p.locator('main input:visible:not([type=checkbox])').first().fill('Unità 10'); await p.keyboard.press('Enter'); await sees(p, 'Unità 10') })
await prova('vede il profilo dell’amministratore', async () => { const p = await enter('marco', { at: '/admin/administrators' }); await p.locator('main a').first().click(); await sees(p, 'Vai alla residenza') })
await prova('revoca un invito', async () => { const p = await enter('marco', { at: `${M}/units` }); await p.getByText('Unità 6', { exact: true }).click(); await p.locator('button:has-text("Genera invito")').click(); await p.getByText(/\/welcome\//).first().waitFor(); await p.locator('button:has-text("Revoca")').first().click(); const again = p.locator('[role=dialog] button:has-text("Revoca"), button:has-text("Sì")').last(); await p.waitForTimeout(500); if (await again.isVisible().catch(() => false)) await again.click(); await p.locator('button:has-text("Genera invito")').waitFor() })
await prova('sposta un documento sull’unità giusta', async () => { const p = await enter('marco', { at: `${M}/documenti` }); await p.locator('#documenti-tab-tutti').click(); await p.locator('[aria-label="Seleziona Manuale ventilazione VMC"]').check(); await p.selectOption('[aria-label="Unità di destinazione"]', { label: 'Unità 5' }); await p.locator('button:text-is("Assegna")').click(); await p.waitForTimeout(2000); await p.reload(); await p.locator('#documenti-tab-tutti').click(); const row = await p.locator('tr:has-text("Manuale ventilazione VMC")').innerText(); must(row.includes('Unità 5'), row.slice(0, 120)) })

await prova('registra la consegna di un’unità nuova', async () => { const p = await enter('marco', { at: `${G}/units` }); await p.getByText('Unità 10', { exact: true }).click(); await p.locator('button:has-text("Registra consegna")').first().click(); await p.locator('input[type=date]:visible').first().fill(day(-10)); await p.locator('[role=dialog] button:has-text("Registra"), [role=dialog] button:has-text("Conferma")').last().click(); await p.waitForTimeout(2500); await p.reload(); await p.getByText('Unità 10', { exact: true }).waitFor(); must(!/Non consegnata/.test(await text(p)), 'non registrata') })
await prova('invita tutte le unità insieme', async () => { const p = await enter('marco', { at: `${G}/units` }); await p.locator('button:has-text("Invita tutte")').click(); await p.waitForTimeout(700); const c = p.locator('[role=dialog] button').last(); if (await c.isVisible().catch(() => false)) await c.click(); await p.getByText('Invito inviato').nth(3).waitFor() })
await prova('modifica un fornitore', async () => { const p = await enter('marco', { at: '/admin/fornitori' }); await p.locator('main button[title="Modifica"], main button:has-text("Modifica")').first().click(); const f = p.locator('main input[name=phone]:visible').first(); await f.fill('0422 777777'); await p.locator('button:text-is("Salva")').first().click(); await sees(p, '0422 777777') })
await prova('collega un lavoro a un fornitore e poi lo toglie', async () => { const p = await enter('marco', { at: '/admin/fornitori' }); const rm = p.locator('main button[title="Rimuovi collegamento"]'); await rm.first().waitFor(); const n = await rm.count(); await p.locator('text=+ Collega un lavoro').first().click(); await p.selectOption('main select[name=residence_id]', { label: 'Residenza Glicine' }); await p.selectOption('main select[name=sistema]', { label: 'Impianto gas' }); await p.locator('button:text-is("Collega")').click(); await p.waitForFunction(k => document.querySelectorAll('main button[title="Rimuovi collegamento"]').length > k, n); await rm.first().click(); await p.locator('main button:text-is("Rimuovi")').first().click(); await p.waitForFunction(k => document.querySelectorAll('main button[title="Rimuovi collegamento"]').length === k, n) })
await prova('rimette un documento segnato non applicabile', async () => { const p = await enter('marco', { at: `${M}/documenti` }); await p.locator('#documenti-tab-parti-comuni').click(); await p.locator('main button:has-text("Esclus"), main summary:has-text("Esclus"), main button:has-text("non applicabil"), main summary:has-text("pplicabil")').last().click(); await p.locator('button:has-text("Annulla esclusione")').first().click(); await p.locator('[aria-label^="Segna non applicabile: Elaborati"]').waitFor() })
await prova('cambia il suo nome nel profilo', async () => { const p = await enter('marco', { at: '/admin/settings' }); await p.getByText('Profilo account').first().click(); await p.locator('main button:has-text("Modifica")').click(); await p.fill('#account-name', 'Marco Prova'); await p.getByText('Salva profilo').click(); await p.waitForTimeout(1500); await p.reload(); await sees(p, 'Marco Prova') })
await prova('toglie e rimette l’amministratore di una residenza', async () => {
  const p = await enter('marco', { at: M }); await p.getByText('Laura Bettin').click(); await p.getByText('Cambia amministratore', { exact: true }).click(); await p.getByText('Conferma', { exact: true }).click(); await sees(p, 'Profili esistenti')
  const l = await enter('laura', { at: '/admin/residences' }); await l.waitForTimeout(800); must(!(await text(l)).includes('Magnolia'), 'Laura vede ancora la residenza')
  await p.getByText('Laura Bettin').last().click(); await p.waitForTimeout(700); const c = p.getByText(/^(Conferma|Assegna)$/).last(); if (await c.isVisible().catch(() => false)) await c.click(); await p.waitForTimeout(1500); await l.reload(); await sees(l, 'Residenza Magnolia')
})
await prova('gli errori dell’AI sui documenti si leggono bene', async () => { aiNext = { status: 529 }; const p = await enter('marco', { at: `${M}/documenti` }); await p.locator('button:has-text("Estrai dati")').click(); await p.waitForTimeout(4000); must(!/overloaded|\{"type"|529/.test(await text(p)), 'mostra l’errore tecnico') })
await prova('la creazione da documento avvisa se l’AI è giù', async () => { aiNext = { status: 529 }; const p = await enter('marco', { at: '/admin/residences/new/da-documento' }); await p.setInputFiles('input[type=file]', REPORT); await p.waitForTimeout(800); const b = p.locator('main button:not([disabled])').last(); if (await b.isVisible().catch(() => false)) await b.click(); await p.waitForTimeout(5000); const t = await text(p); must(!/overloaded|\{"type"|529/.test(t), 'mostra l’errore tecnico'); must(/riprova|non riesc|non disponibil|manuale/i.test(t), 'non dice cosa fare') })

// ══ LAURA, amministratore ══
person = 'Laura'
await prova('vede solo la residenza che segue', async () => { const p = await enter('laura', { at: '/admin/residences' }); await sees(p, 'Residenza Magnolia'); must(!(await text(p)).includes('Glicine'), 'vede Glicine') })
await prova('non vede le segnalazioni degli appartamenti', async () => { const p = await enter('laura', { at: `/admin/segnalazioni/${bagno}` }); await p.waitForTimeout(800); must(!(await text(p)).includes('Macchia di prova'), 'la vede') })
await prova('unisce due segnalazioni uguali in una pratica', async () => { const p = await enter('laura'); await open(p, 'Acqua dal soffitto, posto 1'); await p.locator('fieldset label:has-text("nota di Paolo") input').check(); await p.fill('#nome-pratica', 'Perdita nel garage'); await p.getByText('Crea la pratica').click(); await sees(p, 'Fa parte di') })
await prova('aggiorna la pratica e i residenti lo sanno, senza vedere gli altri', async () => { const p = await enter('laura'); await open(p, 'Acqua dal soffitto, posto 1'); await p.locator('a:has-text("Perdita nel garage")').first().click(); await sees(p, 'Aggiorna tutte insieme'); await p.locator('main button:has-text("Prendi in carico")').click(); await p.locator('button:has-text("Scrivi ai residenti")').click(); const f = p.locator('main form').first(); await f.locator('textarea').fill('Arriva l’impermeabilizzatore'); await f.locator('button[type=submit]').click(); await sees(p, 'Aggiornate 2'); const a = await enter('anna', { at: '/segnalazioni' }); await a.locator('main a:has-text("posto 1")').first().click(); await sees(a, 'impermeabilizzatore'); must(!(await a.content()).includes('nota di Paolo'), 'Anna vede le parole di Paolo') })
await prova('passa una segnalazione all’impresa', async () => { const p = await enter('laura'); await open(p, 'La luce della cabina'); await p.getByText('Passa all’impresa').click(); await p.getByText('Sì, passala').click(); await sees(p, 'La segue impresa'); const m = await enter('marco', { at: '/admin/segnalazioni' }); await sees(m, 'La luce della cabina') })
await prova('prende in carico una manutenzione', async () => { const p = await enter('laura', { at: '/admin/manutenzioni' }); const b = p.locator('main button:has-text("Prendi in carico")'); await b.first().waitFor(); const n = await b.count(); must(n > 0, 'niente da prendere'); await b.first().click(); await p.waitForFunction(k => [...document.querySelectorAll('main button')].filter(x => x.innerText.includes('Prendi in carico')).length < k, n) })
await prova('fa leggere il rapporto all’AI, controlla e salva', async () => {
  const f = (valore, pagina, frase) => ({ valore, pagina, frase })
  aiNext = { text: { tipo: 'intervento', riguarda_la_voce: 'si', data_intervento: f('2026-12-18', 1, 'Data intervento: 18 dicembre 2026'), ditta: f('Ascensori Marca (prova)', 1, 'Ascensori Marca (prova). Rapporto di intervento n. 4471'), esito: f('con_osservazioni', 2, 'Esito: impianto in funzione, con osservazioni.'), prossima_data: f('2027-06-18', 1, 'Prossima visita prevista: 18 giugno 2027'), sintesi: 'Manutenzione ordinaria.', osservazioni: [{ testo: 'La fotocellula al piano 2 va sostituita', entro: null, pagina: 2, frase: 'la fotocellula della porta al piano 2 interviene in ritardo' }] } }
  const p = await enter('laura', { at: '/admin/manutenzioni' }); await p.locator('tr:has-text("ascensore"):has-text("In corso")').first().click(); await p.getByText('Segna completata').click(); await p.setInputFiles('main form input[type=file]', REPORT); await p.getByText('Leggi e compila').click(); await sees(p, 'Ho riempito')
  must(await api('laura', 'completions?select=*&completed_at=gte.2026-12-18&completed_at=lt.2026-12-19') === 0, 'ha salvato prima della conferma'); await p.getByText('Conferma e salva').click(); await sees(p, 'osservazione è in Parti comuni'); await p.goto(`${APP}/admin/segnalazioni`); await sees(p, 'fotocellula')
})
await prova('completa una manutenzione a mano, senza rapporto', async () => { const p = await enter('laura', { at: '/admin/manutenzioni' }); await p.locator('tr:has-text("In corso")').first().click(); await p.getByText('Segna completata').click(); await p.locator('main form textarea').first().fill('Fatto a mano da Laura'); await p.getByText('Conferma e salva').click(); await sees(p, 'Fatto a mano da Laura'); const n = await api('laura', 'completions?select=*'); must(n >= 2, 'non è nel fascicolo') })
await prova('apre documenti e fascicolo della residenza', async () => { const p = await enter('laura', { at: `${M}/documenti` }); await sees(p, 'Panoramica'); await p.goto(`${APP}${M}/fascicolo`); await sees(p, 'Scarica fascicolo') })
await prova('non entra nelle pagine riservate all’impresa', async () => { const p = await enter('laura'); for (const u of ['/admin/fornitori', '/admin/settings', '/admin/administrators', `${M}/units`, `${M}/fornitori`, `${G}/documenti`]) { await p.goto(APP + u); await p.waitForTimeout(900); must(new URL(p.url()).pathname !== u || /Pagina non trovata/.test(await text(p)), `entra in ${u}`) } })

await prova('toglie una segnalazione dalla pratica', async () => { const p = await enter('laura'); await open(p, 'nota di Paolo'); await p.getByText('Togli dalla pratica').click(); await p.getByText('Togli dalla pratica').waitFor({ state: 'detached' }) })

// ══ Persone nuove ══
person = 'Persone nuove'
const join = async url => { const p = await enter(null, { phone: true, at: url }); await p.locator('a[href*="login"], a[href*="accept"], main button').first().click(); await p.locator('button:has-text("Google")').first().click(); await p.locator('a[href^="/entra/nuovo"]').click(); await p.getByRole('button', { name: 'Conferma', exact: true }).click(); return p }
await prova('un residente nuovo accetta l’invito e segnala', async () => { must(inviteUrl, 'invito non creato prima'); const p = await join(inviteUrl); await sees(p, 'Segnala un problema'); await report(p, { place: 'Bagno', what: 'Prima segnalazione del nuovo residente' }) })
await prova('un invito usato non vale più', async () => { const p = await enter(null, { phone: true, at: inviteUrl }); await p.waitForTimeout(800); must(/non|già|scadut|usat/i.test(await text(p)) && !await p.locator('button:has-text("Google")').count(), 'si può riusare') })
await prova('un familiare di Anna entra e vede la stessa casa', async () => { must(familyUrl, 'invito non creato prima'); const p = await join(familyUrl); await sees(p, 'Unità 1'); await p.goto(`${APP}/documenti`); await p.waitForTimeout(600); must(!(await text(p)).includes('Ricevuta mia'), 'vede documenti eliminati') })
await prova('un amministratore nuovo entra e vede la sua residenza', async () => { must(adminUrl, 'invito non creato prima'); const p = await join(adminUrl); await p.waitForURL('**/admin/**'); await p.goto(`${APP}/admin/residences`); await sees(p, 'Residenza Glicine'); must(!(await text(p)).includes('Magnolia'), 'vede anche Magnolia') })
await prova('chi non è entrato finisce alla pagina di accesso', async () => { const p = await enter(null, { at: '/' }); await p.waitForURL('**/auth/login**'); await p.goto(`${APP}/admin/segnalazioni`); await p.waitForURL('**/auth/login**') })
await prova('uscire e rientrare funziona', async () => { const p = await enter('marco'); await p.getByText('Esci dall').first().click(); await p.waitForURL('**/auth/login**'); await p.locator('button:has-text("Google")').click(); await p.locator('a[href^="/entra/marco"]').click(); await p.waitForURL('**/admin/**') })

// ══ Il controllo notturno ══
person = 'Ogni notte'
await prova('il controllo automatico gira senza errori', async () => { must((await fetch(`${APP}/api/cron/daily`)).status === 401, 'aperto a tutti'); const r = await fetch(`${APP}/api/cron/daily`, { headers: { authorization: 'Bearer prova' } }); const j = await r.json(); must(r.ok && !(j.errors > 0 || j.results?.errors > 0), JSON.stringify(j).slice(0, 200)) })

// ══ Tutte le pagine ══
person = 'Tutti'
for (const [key, phone] of [['anna', true], ['paolo', true], ['marco', false], ['marco', true], ['laura', false], ['laura', true]]) await prova(`ogni pagina di ${key} si apre bene${phone ? ' sul telefono' : ''}`, async () => {
  const p = await enter(key, { phone }), done = new Set(), q = ['/', '/profilo', '/admin'], bad = []
  while (q.length && done.size < 60) {
    const u = q.shift(); if (done.has(u)) continue; done.add(u)
    const r = await p.goto(APP + u); await p.waitForTimeout(250); const t = await text(p), w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (r && r.status() >= 500) bad.push(`${u} errore ${r.status()}`); if (w > 1) bad.push(`${u} esce di ${w}px`); if (/undefined|NaN|Invalid Date|\[object/.test(t)) bad.push(`${u} testo rotto`)
    for (const h of await p.locator('a[href^="/"]').evaluateAll(a => a.map(x => x.getAttribute('href').split('#')[0]))) if (!/^\/(api|auth)/.test(h) && !done.has(h)) q.push(h)
  }
  must(done.size > 8, `solo ${done.size} pagine`); must(!bad.length, bad.slice(0, 5).join('; '))
})

// ── Esito ──
await browser.close()
const labErrors = [...new Set(appLog.split('\n').filter(l => /^\[lab\]/.test(l)))]
const ko = results.filter(r => r.error)
fs.writeFileSync(path.join(OUT, 'esito.json'), JSON.stringify({ quando: new Date().toISOString(), sistema: process.platform, results, labErrors }, null, 1))
console.log(`\n${results.length - ko.length} su ${results.length} prove passate su ${process.platform}.${ko.length ? ' Non passano:' : ''}`)
for (const r of ko) console.log(`  ${r.person}: ${r.name}`)
if (labErrors.length) console.log(`Errori del finto Supabase:\n  ${labErrors.slice(0, 10).join('\n  ').slice(0, 2500)}`)
if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Esito ${process.platform}::${results.length - ko.length} su ${results.length} passate`)
lab.kill(); ai.close(); setTimeout(() => process.exit(ko.length ? 1 : 0), 1500)
