// npm run lab            apre CasaZero sul proprio PC con dati inventati
// npm run lab -- --nuovo  riparte da zero, cancellando quello che si è provato
//
// Niente Supabase, niente database vero, niente email: ogni indirizzo e chiave
// viene sostituito qui sotto PRIMA di avviare Next, quindi un .env.local con le
// chiavi vere non conta. Fa eccezione ANTHROPIC_API_KEY: se c'è, l'AI è vera.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite, types } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { ids, seed } from './seed.mjs'
import { startSupabase } from './supabase.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const LAB = path.join(ROOT, '.lab'), DATA = path.join(LAB, 'db'), FILES = path.join(LAB, 'files'), REPORT = path.join(LAB, 'rapporto-ascensore.pdf'), READY = path.join(LAB, 'pronto.txt')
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

// Le migrazioni sono parte della firma: se cambiano, i dati di prova ripartono.
const migrations = fs.readdirSync(SQL_DIR).filter(f => f.endsWith('.sql')).sort()
const signature = migrations.map(f => `${f}:${fs.statSync(path.join(SQL_DIR, f)).size}`).join('\n')
const fresh = process.argv.includes('--nuovo') || !fs.existsSync(READY) || fs.readFileSync(READY, 'utf8') !== signature
if (fresh) fs.rmSync(LAB, { recursive: true, force: true })
fs.mkdirSync(FILES, { recursive: true })

console.log(fresh ? '\nPreparo i dati di prova, serve qualche secondo…' : '\nRiapro i dati di prova dell’ultima volta…')
const db = await PGlite.create({ dataDir: DATA, extensions: { pgcrypto }, parsers: { [types.DATE]: v => v, [types.INT8]: v => Number(v), [types.TIMESTAMPTZ]: v => new Date(v).toISOString() } })
if (fresh) {
  await db.exec(fs.readFileSync(path.join(ROOT, 'scripts/lab/boot.sql'), 'utf8'))
  // Il catalogo iniziale (seed.sql) va dopo la 002, come nella storia del progetto.
  const files = [...migrations.slice(0, 2).map(f => path.join(SQL_DIR, f)), path.join(ROOT, 'supabase/seed.sql'), ...migrations.slice(2).map(f => path.join(SQL_DIR, f))]
  for (const f of files) {
    try { await db.exec(fs.readFileSync(f, 'utf8')) } catch (e) {
      // Alcune migrazioni vecchie dipendono da parti di Supabase che qui non esistono.
      await db.exec('ROLLBACK').catch(() => {})
      console.warn(`  salto ${path.basename(f)}: ${e.message}`)
    }
  }
}
await db.exec('SET search_path = public, extensions')
if (fresh) { await seed({ db, files: FILES, report: REPORT }); fs.writeFileSync(READY, signature) }

const local = path.join(ROOT, '.env.local')
const ai = Boolean(process.env.ANTHROPIC_API_KEY?.trim()) || (process.env.ANTHROPIC_API_KEY === undefined && fs.existsSync(local) && /^\s*ANTHROPIC_API_KEY\s*=\s*["']?[^\s"']/m.test(fs.readFileSync(local, 'utf8')))
const server = await startSupabase({ db, files: FILES, port: API, app: APP_URL, people: PEOPLE, report: REPORT, ai })

const next = spawn(process.execPath, [path.join(ROOT, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(APP), '-H', 'localhost'], {
  cwd: ROOT, stdio: 'inherit',
  env: {
    ...process.env, CZ_LAB: '1', NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: API_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: key('anon'), SUPABASE_SERVICE_ROLE_KEY: key('service_role'),
    NEXT_PUBLIC_APP_URL: APP_URL, RESEND_API_KEY: '', RESEND_FROM: '', CRON_SECRET: 'prova',
  },
})
console.log(`\n  Apri nel browser:  ${START_URL}\n  Da lì scegli con chi entrare. AI: ${ai ? 'attiva' : 'spenta'}. Per chiudere: Ctrl+C\n`)
let closing = false
async function close(code) { if (closing) return; closing = true; next.kill(); server.close(); await db.close().catch(() => {}); process.exit(code) }
next.on('exit', code => close(code ?? 0))
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => close(0))
