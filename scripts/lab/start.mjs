// npm run lab        apre CasaZero sul proprio PC con dati inventati
// npm run lab:nuovo  riparte da zero, cancellando quello che si è provato
// Con --dev usa next dev (per chi sta modificando il codice).
//
// Niente Supabase, niente database vero, niente email: ogni indirizzo e chiave
// viene sostituito qui sotto PRIMA di avviare Next, quindi un .env.local con le
// chiavi vere non conta. Fa eccezione ANTHROPIC_API_KEY: se c'è, l'AI è vera.
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite, types } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { alignCatalog, alignSchema } from './catalogo.mjs'
import { ids, seed } from './seed.mjs'
import { startSupabase } from './supabase.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
// Le prove automatiche usano una cartella loro: non toccano quello che si è provato a mano.
const LAB = path.join(ROOT, process.env.CZ_LAB_DIR || '.lab'), DATA = path.join(LAB, 'db'), FILES = path.join(LAB, 'files'), REPORT = path.join(LAB, 'rapporto-ascensore.pdf'), READY = path.join(LAB, 'pronto.txt')
const API = 54399, APP = 3100
// L'app gira su "localhost" perché Next riscrive così gli indirizzi dei suoi rimandi.
const API_URL = `http://127.0.0.1:${API}`, APP_URL = `http://localhost:${APP}`, START_URL = `http://localhost:${API}`
const SQL_DIR = path.join(ROOT, 'supabase/migrations')
const PEOPLE = [
  { key: 'anna', id: ids.res1, name: 'Anna, residente', what: 'Residenza Magnolia, Unità 1. Meglio con la finestra stretta come un telefono' },
  { key: 'paolo', id: ids.res2, name: 'Paolo, residente', what: 'Residenza Magnolia, Unità 2. Per vedere che non vede le cose di Anna' },
  { key: 'marco', id: ids.impresa, name: 'Marco, impresa', what: 'Vede tutte le residenze e il Post-vendita' },
  { key: 'laura', id: ids.admin, name: 'Laura, amministratore', what: 'Segue le Parti comuni della Residenza Magnolia' },
]
const key = role => ['{"alg":"none"}', JSON.stringify({ role, exp: 4102444800 })].map(x => Buffer.from(x).toString('base64url')).join('.') + '.x'
const free = port => new Promise(ok => { const s = net.createServer().once('error', () => ok(false)).listen(port, '127.0.0.1', () => s.close(() => ok(true))) })

for (const port of [API, APP]) if (!(await free(port))) { console.error(`\nLa porta ${port} è già occupata. Se la prova è già aperta in un'altra finestra, chiudila e riprova.\n`); process.exit(1) }

// Migrazioni, catalogo e dati inventati fanno la firma: se cambiano, i dati di prova ripartono.
const migrations = fs.readdirSync(SQL_DIR).filter(f => f.endsWith('.sql')).sort()
const signature = [...migrations.map(f => path.join(SQL_DIR, f)), ...['boot.sql', 'catalogo.mjs', 'seed.mjs'].map(f => path.join(ROOT, 'scripts/lab', f))].map(f => `${path.basename(f)}:${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16)}`).join('\n')
let fresh = process.argv.includes('--nuovo') || !fs.existsSync(READY) || fs.readFileSync(READY, 'utf8') !== signature
const reset = () => { fs.rmSync(DATA, { recursive: true, force: true }); fs.rmSync(FILES, { recursive: true, force: true }); fs.rmSync(READY, { force: true }) }
if (fresh) reset()
fs.mkdirSync(FILES, { recursive: true })

console.log(fresh ? '\nPreparo i dati di prova, serve qualche secondo…' : '\nRiapro i dati di prova dell’ultima volta…')
const open = () => PGlite.create({ dataDir: DATA, extensions: { pgcrypto }, parsers: { [types.DATE]: v => v, [types.INT8]: v => Number(v), [types.TIMESTAMPTZ]: v => new Date(v).toISOString() } })
let db
try { db = await open() } catch (e) {
  // Chiusa male l'ultima volta (PC spento, finestra uccisa): si riparte da capo.
  console.warn('  I dati dell’ultima volta non si aprono, ricomincio da capo.', e.message)
  reset(); fs.mkdirSync(FILES, { recursive: true }); fresh = true; db = await open()
}
if (fresh) {
  await db.exec(fs.readFileSync(path.join(ROOT, 'scripts/lab/boot.sql'), 'utf8'))
  // Il catalogo iniziale (seed.sql) va dopo la 002, come nella storia del progetto.
  const files = [...migrations.slice(0, 2).map(f => path.join(SQL_DIR, f)), path.join(ROOT, 'supabase/seed.sql'), ...migrations.slice(2).map(f => path.join(SQL_DIR, f))]
  for (const f of files) {
    if (path.basename(f).startsWith('056_')) await alignCatalog(db) // i testi della 056 cercano gli id veri
    try { await db.exec(fs.readFileSync(f, 'utf8')) } catch (e) {
      // Alcune migrazioni vecchie dipendono da parti di Supabase che qui non esistono.
      await db.exec('ROLLBACK').catch(() => {})
      console.warn(`  salto ${path.basename(f)}: ${e.message}`)
    }
  }
}
if (fresh) await alignSchema(db)
await db.exec('SET search_path = public, extensions')
if (fresh) { await seed({ db, files: FILES, report: REPORT }); fs.writeFileSync(READY, signature) }

const local = path.join(ROOT, '.env.local')
const ai = Boolean(process.env.ANTHROPIC_API_KEY?.trim()) || (process.env.ANTHROPIC_API_KEY === undefined && fs.existsSync(local) && /^\s*ANTHROPIC_API_KEY\s*=\s*["']?[^\s"']/m.test(fs.readFileSync(local, 'utf8')))
const server = await startSupabase({ db, files: FILES, port: API, app: APP_URL, people: PEOPLE, report: REPORT, ai })

const env = {
  ...process.env, CZ_LAB: '1', NEXT_TELEMETRY_DISABLED: '1',
  NEXT_PUBLIC_SUPABASE_URL: API_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: key('anon'), SUPABASE_SERVICE_ROLE_KEY: key('service_role'),
  NEXT_PUBLIC_APP_URL: APP_URL, RESEND_API_KEY: '', RESEND_FROM: '', CRON_SECRET: 'prova',
}
const NEXT = path.join(ROOT, 'node_modules/next/dist/bin/next')

// Si usa la versione compilata: pagine veloci e comportamento uguale a quello vero.
// Si ricompila solo se il codice è cambiato. Se non riesce, si ripiega su next dev.
let dev = process.argv.includes('--dev')
if (!dev) {
  const hash = crypto.createHash('sha256')
  const walk = dir => { for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : 1))) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f); else hash.update(f).update(fs.readFileSync(f)) } }
  walk(path.join(ROOT, 'src')); walk(path.join(ROOT, 'public'))
  for (const f of ['package-lock.json', 'next.config.ts']) hash.update(fs.readFileSync(path.join(ROOT, f)))
  const code = hash.digest('hex'), BUILT = path.join(ROOT, '.next-lab', 'codice.txt')
  if (!fs.existsSync(BUILT) || fs.readFileSync(BUILT, 'utf8') !== code) {
    console.log('\nPreparo l’app. La prima volta ci vogliono uno o due minuti…')
    const built = spawnSync(process.execPath, [NEXT, 'build', '--no-lint'], { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    if (built.status === 0) fs.writeFileSync(BUILT, code)
    else { console.warn(`\nNon riesco a prepararla nella versione veloce, uso quella lenta: funziona uguale.\n${(built.stderr || built.stdout || '').slice(-1500)}`); dev = true }
  }
}
const next = spawn(process.execPath, [NEXT, dev ? 'dev' : 'start', '-p', String(APP), '-H', 'localhost'], { cwd: ROOT, stdio: 'inherit', env })
console.log(`\n  Apri nel browser:  ${START_URL}\n  Da lì scegli con chi entrare. AI: ${ai ? 'attiva' : 'spenta'}. Per chiudere: Ctrl+C\n`)
// Sul PC il browser si apre da solo appena l'app risponde.
if (!process.env.CZ_LAB_DIR && (process.platform === 'win32' || process.platform === 'darwin')) {
  for (let i = 0; i < 60; i++) {
    if (await fetch(`${APP_URL}/auth/login`).then(r => r.ok, () => false)) {
      if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', START_URL], { stdio: 'ignore', detached: true }).unref()
      else spawn('open', [START_URL], { stdio: 'ignore', detached: true }).unref()
      break
    }
    await new Promise(r => setTimeout(r, 1000))
  }
}
let closing = false
async function close(code) { if (closing) return; closing = true; next.kill(); server.close(); await db.close().catch(() => {}); process.exit(code) }
next.on('exit', code => close(code ?? 0))
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => close(0))
