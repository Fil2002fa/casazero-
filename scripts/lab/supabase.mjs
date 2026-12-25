// Finto Supabase per la prova sul proprio PC: PostgREST, Auth e Storage quanto
// basta all'app, sopra un Postgres incorporato (PGlite). Ogni query gira con il
// ruolo e l'utente veri (SET ROLE + claim): le regole di accesso sono quelle del
// progetto. Ascolta solo sul proprio computer e contiene solo dati inventati.
// NON È UN SERVER DI AUTENTICAZIONE: chiunque lo raggiunga entra come chi vuole.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

let db0, FILES, BUCKETS, PAGE
const id = s => { if (!/^[a-zA-Z_][\w]*$/.test(s)) throw Object.assign(new Error('nome non valido: ' + s), { status: 400 }); return `"${s}"` }
let META
async function meta() {
  if (META) return META
  const c = await db0.query(`select table_name t, column_name c, data_type d, udt_name u from information_schema.columns where table_schema='public'`)
  const f = await db0.query(`select conname, conrelid::regclass::text a, confrelid::regclass::text b,
    (select attname from pg_attribute where attrelid=conrelid and attnum=conkey[1]) ac, (select attname from pg_attribute where attrelid=confrelid and attnum=confkey[1]) bc,
    exists(select 1 from pg_index i where i.indrelid=conrelid and i.indisunique and i.indkey::text = conkey[1]::text) uniq
    from pg_constraint where contype='f' and connamespace='public'::regnamespace`)
  const cols = {}; for (const r of c.rows) (cols[r.t] ??= {})[r.c] = r
  return (META = { cols, fks: f.rows })
}
function splitTop(s) { const out = []; let d = 0, q = false, cur = ''; for (const ch of s) { if (ch === '"') q = !q; if (!q) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur); cur = ''; continue } } cur += ch } if (cur.trim()) out.push(cur); return out.map(x => x.trim()) }
function parseSelect(s) {
  return splitTop(s.replace(/\s+/g, '')).map(p => {
    const m = /^(?:([\w]+):)?([\w]+)(?:!([\w]+))?(?:!([\w]+))?\((.*)\)$/.exec(p)
    if (m) { const hints = [m[3], m[4]].filter(Boolean); return { rel: m[2], alias: m[1] ?? m[2], inner: hints.includes('inner'), hint: hints.find(h => h !== 'inner' && h !== 'left'), sel: parseSelect(m[5]) } }
    const n = /^(?:(\w+):)?(\*|\w+)$/.exec(p); if (!n) throw Object.assign(new Error('select: ' + p), { status: 400 }); return { col: n[2], alias: n[1] ?? n[2] }
  })
}
const text = v => v === null || v === undefined ? null : Array.isArray(v) ? '{' + v.map(x => x === null ? 'NULL' : '"' + String(x).replace(/(["\\\\])/g, '\\\\$1') + '"').join(',') + '}' : typeof v === 'object' ? JSON.stringify(v) : String(v)
class Q { constructor() { this.v = [] } p(x) { this.v.push(text(x)); return `$${this.v.length}::text` } }
let n = 0
function relOf(M, table, node) {
  const c = M.fks.filter(f => (f.a === table && f.b === node.rel) || (f.b === table && f.a === node.rel)).filter(f => !node.hint || f.conname === node.hint || f.ac === node.hint)
  if (c.length !== 1) throw Object.assign(new Error(`relazione ${table}->${node.rel}: ${c.length}`), { status: 300, code: c.length ? 'PGRST201' : 'PGRST200' })
  const f = c[0]; return f.a === table ? { one: true, on: (o, i) => `${i}.${id(f.bc)}=${o}.${id(f.ac)}` } : { one: f.uniq, on: (o, i) => `${i}.${id(f.ac)}=${o}.${id(f.bc)}` }
}
function lit(M, table, col, v, q) { const t = M.cols[table]?.[col]; if (!t) throw Object.assign(new Error(`colonna ${table}.${col} inesistente`), { status: 400, code: '42703' }); return `${q.p(v)}::${t.d === 'ARRAY' ? t.u.slice(1) + '[]' : t.d === 'USER-DEFINED' ? 'public.' + t.u : t.u}` }
function cond(M, table, a, col, expr, q) {
  let neg = false; if (expr.startsWith('not.')) { neg = true; expr = expr.slice(4) }
  const i = expr.indexOf('.'), op = expr.slice(0, i), v = expr.slice(i + 1)
  // payload->>chiave: confronto sul testo dentro un campo jsonb.
  const j = /^(\w+)->>(\w+)$/.exec(col), c = j ? `(${a}.${id(j[1])}->>'${j[2]}')` : `${a}.${id(col)}`
  const ops = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }
  let s
  if (ops[op]) s = `${c} ${ops[op]} ${j ? q.p(v) : lit(M, table, col, v, q)}`
  else if (op === 'is') s = `${c} IS ${{ null: 'NULL', true: 'TRUE', false: 'FALSE' }[v]}`
  else if (op === 'in') { const xs = splitTop(v.slice(1, -1)).map(x => x.replace(/^"|"$/g, '')); s = xs.length ? `${c} IN (${xs.map(x => lit(M, table, col, x, q)).join(',')})` : 'false' }
  else if (op === 'like' || op === 'ilike') s = `${c}::text ${op} ${q.p(v.replaceAll('*', '%'))}`
  else if (op === 'cs') s = `${c} @> ${lit(M, table, col, v, q)}`
  else throw Object.assign(new Error('operatore ' + op), { status: 400 })
  return neg ? `NOT (${s})` : s
}
function logic(M, table, a, kind, body, q) {
  return '(' + splitTop(body.slice(1, -1)).map(p => { const g = /^(and|or)(\(.*\))$/.exec(p); if (g) return logic(M, table, a, g[1], g[2], q); const i = p.indexOf('.'); return cond(M, table, a, p.slice(0, i), p.slice(i + 1), q) }).join(kind === 'or' ? ' OR ' : ' AND ') + ')'
}
function where(M, table, a, params, prefix, q) {
  const w = []
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue
    if (k === `${prefix}or` || k === `${prefix}and`) { w.push(logic(M, table, a, k.slice(prefix.length), v, q)); continue }
    if (!k.startsWith(prefix)) continue
    const c = k.slice(prefix.length); if (c.includes('.') || ['order', 'limit', 'offset'].includes(c)) continue
    w.push(cond(M, table, a, c, v, q))
  }
  return w
}
function build(M, table, nodes, a, params, prefix, q) {
  const cols = [], w = where(M, table, a, params, prefix, q), joins = []
  for (const x of nodes) {
    if (x.col === '*') { for (const c of Object.keys(M.cols[table])) cols.push(`'${c}', ${a}.${id(c)}`); continue }
    if (x.col) { if (!M.cols[table]?.[x.col]) throw Object.assign(new Error(`column ${table}.${x.col} does not exist`), { status: 400, code: '42703' }); cols.push(`'${x.alias}', ${a}.${id(x.col)}`); continue }
    const r = relOf(M, table, x), b = `r${++n}`, counts = x.sel.length === 1 && x.sel[0].col === 'count', sub = counts ? null : build(M, x.rel, x.sel, b, params, `${prefix}${x.rel}.`, q)
    const from = counts ? '' : `FROM public.${id(x.rel)} ${b} ${sub.joins.join(' ')} WHERE ${[r.on(a, b), ...sub.w].join(' AND ')}`
    if (counts) { joins.push(`LEFT JOIN LATERAL (SELECT jsonb_build_array(jsonb_build_object('count', count(*))) o ${`FROM public.${id(x.rel)} ${b} WHERE ${[r.on(a, b), ...where(M, x.rel, b, params, `${prefix}${x.rel}.`, q)].join(' AND ')}`}) l${b} ON true`); cols.push(`'${x.alias}', l${b}.o`); continue }
    const at = `${prefix}${x.rel}.`, get = k => params.find(([y]) => y === at + k)?.[1], tail = `${order(b, get('order'))}${get('limit') ? ' LIMIT ' + Number(get('limit')) : ''}`
    joins.push(r.one ? `LEFT JOIN LATERAL (SELECT ${sub.obj} o ${from} LIMIT 1) l${b} ON true` : `LEFT JOIN LATERAL (SELECT coalesce(jsonb_agg(z.o),'[]') o, count(*) c FROM (SELECT ${sub.obj} o ${from}${tail}) z) l${b} ON true`)
    cols.push(`'${x.alias}', l${b}.o`)
    if (x.inner) w.push(r.one ? `l${b}.o IS NOT NULL` : `l${b}.c > 0`)
  }
  // jsonb_build_object ha un tetto di 100 argomenti
  const parts = []; for (let i = 0; i < cols.length; i += 40) parts.push(`jsonb_build_object(${cols.slice(i, i + 40).join(',')})`)
  return { obj: parts.join('||') || `'{}'::jsonb`, w, joins }
}
function order(a, s) { return s ? ' ORDER BY ' + s.split(',').map(p => { const [c, ...m] = p.split('.'); return `${a}.${id(c)} ${m.includes('desc') ? 'DESC' : 'ASC'} ${m.includes('nullsfirst') ? 'NULLS FIRST' : m.includes('nullslast') ? 'NULLS LAST' : ''}` }).join(',') : '' }
const jwt = t => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url')) } catch { return null } }
const tokenFor = (sub, role = 'authenticated') => ['{"alg":"none"}', JSON.stringify({ sub, role, aud: role, exp: 4102444800 })].map(x => Buffer.from(x).toString('base64url')).join('.') + '.x'
async function asUser(req, fn) {
  const c = jwt((req.headers.authorization ?? '').replace('Bearer ', '')) ?? {}
  const role = ['anon', 'authenticated', 'service_role'].includes(c.role) ? c.role : 'anon'
  return db0.transaction(async db => {
    await db.query(`SET LOCAL ROLE ${role}`)
    await db.query(`select set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.role',$2,true), set_config('request.jwt.claims',$3,true)`, [c.sub ?? '', role, JSON.stringify(c)])
    return fn(db, c)
  })
}
const body = req => new Promise(r => { const b = []; req.on('data', x => b.push(x)); req.on('end', () => r(Buffer.concat(b))) })
async function rest(req, res, url, raw) {
  const M = await meta(), name = url.pathname.slice('/rest/v1/'.length), prefer = req.headers.prefer ?? '', params = [...url.searchParams], single = (req.headers.accept ?? '').includes('vnd.pgrst.object')
  const send = (rows, count, status = 200) => {
    const h = { 'content-type': 'application/json' }; if (count != null) h['content-range'] = `${rows.length ? `0-${rows.length - 1}` : '*'}/${count}`
    if (single) { if (rows.length !== 1) { res.writeHead(406, h); return res.end(JSON.stringify({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows` })) } res.writeHead(status, h); return res.end(JSON.stringify(rows[0])) }
    res.writeHead(status, h); res.end(req.method === 'HEAD' ? '' : JSON.stringify(rows))
  }
  if (name.startsWith('rpc/')) {
    const fn = name.slice(4), a = JSON.parse(raw.toString() || '{}')
    return asUser(req, async db => {
      const f = (await db.query(`select p.proretset, t.typtype, t.typname, p.proargnames, array(select format_type(x,null) from unnest(p.proargtypes) x) ty from pg_proc p join pg_type t on t.oid=p.prorettype where proname=$1 and pronamespace='public'::regnamespace`, [fn])).rows[0]
      if (!f) throw Object.assign(new Error('funzione ' + fn), { status: 404, code: 'PGRST202' })
      const q = new Q(), args = Object.entries(a).map(([k, v]) => { const ty = f.ty[f.proargnames.indexOf(k)]; return `${id(k)} => ${q.p(ty?.startsWith('json') && v !== null ? JSON.stringify(v) : v)}::${ty}` })
      const r = await db.query(`select * from public.${id(fn)}(${args.join(',')})`, q.v)
      const out = f.proretset || f.typname === 'record' ? r.rows : f.typname === 'void' ? null : r.rows[0]?.[fn] ?? r.rows[0]
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(single && Array.isArray(out) ? out[0] : out))
    })
  }
  const table = name; if (!M.cols[table]) throw Object.assign(new Error(`tabella ${table} inesistente`), { status: 404, code: 'PGRST205' })
  const sel = parseSelect(url.searchParams.get('select') || '*')
  return asUser(req, async db => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      const q = new Q(), b = build(M, table, sel, 't', params, '', q), W = b.w.length ? ' WHERE ' + b.w.join(' AND ') : '', base = `FROM public.${id(table)} t ${b.joins.join(' ')}${W}`
      const count = prefer.includes('count=exact') ? (await db.query(`select count(*)::int c ${base}`, q.v)).rows[0].c : null
      const rows = req.method === 'HEAD' ? [] : (await db.query(`select ${b.obj} o ${base}${order('t', url.searchParams.get('order'))} ${url.searchParams.get('limit') ? 'LIMIT ' + Number(url.searchParams.get('limit')) : ''} ${url.searchParams.get('offset') ? 'OFFSET ' + Number(url.searchParams.get('offset')) : ''}`, q.v)).rows.map(r => r.o)
      return send(rows, count)
    }
    const q = new Q(), back = prefer.includes('return=representation'); let sql
    const val = (c, v) => { const t = M.cols[table][c]; if (!t) throw Object.assign(new Error(`colonna ${c}`), { status: 400, code: 'PGRST204' }); return `${q.p(t.u.startsWith('json') && v !== null ? JSON.stringify(v) : v)}::${t.d === 'ARRAY' ? t.u.slice(1) + '[]' : t.d === 'USER-DEFINED' ? 'public.' + t.u : t.u}` }
    if (req.method === 'POST') {
      const rows = [].concat(JSON.parse(raw)); if (!rows.length) return send([], null, 201)
      const cols = [...new Set(rows.flatMap(Object.keys))]; const conf = url.searchParams.get('on_conflict')
      sql = `INSERT INTO public.${id(table)} (${cols.map(id)}) VALUES ${rows.map(r => `(${cols.map(c => r[c] === undefined ? 'DEFAULT' : val(c, r[c]))})`)}`
      if (prefer.includes('resolution=')) sql += ` ON CONFLICT (${(conf ?? 'id').split(',').map(id)}) ` + (prefer.includes('ignore') ? 'DO NOTHING' : `DO UPDATE SET ${cols.map(c => `${id(c)}=excluded.${id(c)}`)}`)
    } else {
      const w = where(M, table, 'm', params, '', q)
      if (req.method === 'PATCH') { const o = JSON.parse(raw); sql = `UPDATE public.${id(table)} m SET ${Object.entries(o).map(([c, v]) => `${id(c)}=${val(c, v)}`)}` } else sql = `DELETE FROM public.${id(table)} m`
      if (!w.length) throw Object.assign(new Error('scrittura senza filtro'), { status: 400 }); sql += ' WHERE ' + w.join(' AND ')
    }
    if (!back) { const r = await db.query(sql, q.v); res.writeHead(req.method === 'POST' ? 201 : 204, prefer.includes('count') ? { 'content-range': `*/${r.affectedRows}` } : {}); return res.end() }
    const r = await db.query(sql + ' RETURNING *', q.v); if (!r.rows.length) return send([], null)
    if (sel.every(x => x.col)) return send(r.rows.map(row => Object.fromEntries(sel.flatMap(x => x.col === '*' ? Object.entries(row) : [[x.alias, row[x.col]]]))), null, req.method === 'POST' ? 201 : 200)
    const q2 = new Q(), b = build(M, table, sel, 't', [], '', q2); const rr = await db.query(`select ${b.obj} o from public.${id(table)} t ${b.joins.join(' ')} where t.id = any(${q2.p(r.rows.map(x => x.id))}::uuid[])`, q2.v); return send(rr.rows.map(x => x.o), null)
  })
}
const uobj = u => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, user_metadata: u.raw_user_meta_data, app_metadata: {}, identities: [], created_at: u.created_at })
async function auth(req, res, url, raw) {
  const j = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
  const p = url.pathname.slice('/auth/v1'.length)
  if (p === '/user' && req.method === 'PUT') { const c = jwt((req.headers.authorization ?? '').replace('Bearer ', '')), d = JSON.parse(raw.toString() || '{}'); const u = c?.sub && (await db0.query('update auth.users set raw_user_meta_data = raw_user_meta_data || $2::jsonb where id=$1::uuid returning *', [c.sub, JSON.stringify(d.data ?? {})])).rows[0]; return u ? j(200, uobj(u)) : j(401, { msg: 'invalid token' }) }
  // "Accedi con Google" nella prova: si sceglie una persona, o se ne crea una nuova.
  if (p === '/authorize') return chooser(res, { ...PAGE, back: url.searchParams.get('redirect_to') })
  if (p === '/token' && url.searchParams.get('grant_type') === 'pkce') { const u = (await db0.query('select * from auth.users where id::text=$1', [JSON.parse(raw).auth_code])).rows[0]; return u ? j(200, { ...session(u.id), user: uobj(u) }) : j(400, { code: 'bad_code', msg: 'codice non valido' }) }
  if (p === '/otp') return j(422, { code: 'otp_disabled', msg: 'Nella prova non partono email: usa Continua con Google' })
  if (p === '/user') { const c = jwt((req.headers.authorization ?? '').replace('Bearer ', '')); const u = c?.sub && (await db0.query('select * from auth.users where id=$1', [c.sub])).rows[0]; return u ? j(200, uobj(u)) : j(401, { code: 401, msg: 'invalid token' }) }
  if (p.startsWith('/admin/users/')) { const u = (await db0.query('select * from auth.users where id=$1', [p.split('/').pop()])).rows[0]; return u ? j(200, uobj(u)) : j(404, { msg: 'User not found' }) }
  if (p === '/logout') return j(204, {})
  return j(404, { msg: 'non simulato: ' + p })
}
const sign = (b, p, k) => crypto.createHash('sha256').update(`${b}/${p}/${k}`).digest('hex')
async function storage(req, res, url, raw) {
  const j = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
  const p = decodeURIComponent(url.pathname.slice('/storage/v1/object/'.length)), file = (b, k) => { const f = path.join(FILES, b, k); if (!f.startsWith(path.join(FILES, b) + path.sep)) throw Object.assign(new Error('path'), { status: 400 }); return f }
  const split = s => { const i = s.indexOf('/'); if (i < 0) return [s, '']; return [s.slice(0, i), s.slice(i + 1)] }
  const parseUp = () => { const ct = req.headers['content-type'] ?? ''; if (!ct.startsWith('multipart/')) return { data: raw, type: ct }; const bd = '--' + /boundary=(.+)$/.exec(ct)[1]; let at = 0; while ((at = raw.indexOf(bd, at)) >= 0) { const hs = at + bd.length + 2, he = raw.indexOf('\r\n\r\n', hs); if (he < 0) break; const h = raw.subarray(hs, he).toString(), end = raw.indexOf('\r\n' + bd, he); if (/filename=|name=""/.test(h)) return { data: raw.subarray(he + 4, end), type: /content-type: (.+)/i.exec(h)?.[1]?.trim() ?? '' }; at = end } return { data: Buffer.alloc(0), type: '' } }
  const put = async (db, b, k) => { const { data, type } = parseUp(); const bk = BUCKETS[b]; if (!bk) return j(404, { message: 'Bucket not found' }); if (bk.file_size_limit && data.length > bk.file_size_limit) return j(413, { statusCode: '413', message: 'The object exceeded the maximum allowed size' }); if (bk.allowed_mime_types && !bk.allowed_mime_types.includes(type)) return j(415, { statusCode: '415', message: `mime type ${type} is not supported` }); await db.query('insert into storage.objects(bucket_id,name,owner_id,metadata) values($1,$2,auth.uid()::text,$3)', [b, k, { mimetype: type, size: data.length }]); fs.mkdirSync(path.dirname(file(b, k)), { recursive: true }); fs.writeFileSync(file(b, k), data); j(200, { Key: `${b}/${k}`, path: k, fullPath: `${b}/${k}` }) }
  const give = async (db, b, k) => { const o = (await db.query('select * from storage.objects where bucket_id=$1 and name=$2', [b, k])).rows[0]; if (!o) return j(400, { statusCode: '404', error: 'not_found', message: 'Object not found' }); res.writeHead(200, { 'content-type': o.metadata?.mimetype ?? 'application/octet-stream', ...(url.searchParams.has('download') ? { 'content-disposition': 'attachment' } : {}) }); res.end(fs.readFileSync(file(b, k))) }
  if (p.startsWith('upload/sign/')) { const [b, k] = split(p.slice(12)); if (req.method === 'POST') return asUser(req, async (db, c) => { if (c.role !== 'service_role') { await db.query('savepoint s'); await db.query('insert into storage.objects(bucket_id,name,owner_id) values($1,$2,auth.uid()::text)', [b, k]); await db.query('rollback to s') } j(200, { url: `/object/upload/sign/${b}/${k}?token=${sign(b, k, 'up')}` }) }); if (url.searchParams.get('token') !== sign(b, k, 'up')) return j(400, { message: 'token' }); return put(db0, b, k) }
  if (p.startsWith('sign/')) { const [b, k] = split(p.slice(5)); if (req.method === 'GET') { if (url.searchParams.get('token') !== sign(b, k, 'dl')) return j(400, { message: 'token' }); return give(db0, b, k) } const ps = k ? null : JSON.parse(raw).paths; const bk = b || p.slice(5); return asUser(req, async db => { const one = async x => (await db.query('select 1 from storage.objects where bucket_id=$1 and name=$2', [bk, x])).rows.length ? { path: x, signedURL: `/object/sign/${bk}/${x}?token=${sign(bk, x, 'dl')}`, error: null } : { path: x, signedURL: null, error: 'Either the object does not exist or you do not have access to it' }; if (ps) return j(200, await Promise.all(ps.map(one))); const r = await one(k); r.error ? j(400, { message: r.error }) : j(200, r) }) }
  // .list(cartella, { search }): i file di una sola cartella, come li vede chi chiede.
  if (p.startsWith('list/')) { const o = JSON.parse(raw), dir = o.prefix ? o.prefix.replace(/\/$/, '') + '/' : ''; return asUser(req, async db => { const r = await db.query(`select id, name, metadata, created_at, created_at updated_at from storage.objects where bucket_id=$1 and left(name, length($2::text)) = $2::text order by name`, [p.slice(5), dir]); j(200, r.rows.map(x => ({ ...x, name: x.name.slice(dir.length) })).filter(x => !x.name.includes('/') && x.name.includes(o.search ?? '')).slice(o.offset ?? 0, (o.offset ?? 0) + (o.limit ?? 100))) }) }
  // .info() e .exists()
  if (p.startsWith('info/') || req.method === 'HEAD') { const [b, k] = split(p.replace(/^info\//, '').replace(/^authenticated\//, '')); return asUser(req, async db => { const o = (await db.query('select * from storage.objects where bucket_id=$1 and name=$2', [b, k])).rows[0]; if (!o) return j(req.method === 'HEAD' ? 404 : 400, { statusCode: '404', error: 'not_found', message: 'Object not found' }); j(200, { id: o.id, name: o.name, size: o.metadata?.size, content_type: o.metadata?.mimetype, metadata: {}, created_at: o.created_at }) }) }
  if (p.startsWith('public/')) { const [b, k] = split(p.slice(7)); return give(db0, b, k) }
  const q = p.replace(/^authenticated\//, '').replace(/^info\//, ''), [b, k] = q.includes('/') ? split(q) : [q, '']
  if (req.method === 'GET') return asUser(req, db => give(db, b, k))
  if (req.method === 'POST' || req.method === 'PUT') return asUser(req, db => put(db, b, k))
  if (req.method === 'DELETE') return asUser(req, async db => { const r = await db.query('delete from storage.objects where bucket_id=$1 and name = any($2) returning name', [b, JSON.parse(raw).prefixes]); j(200, r.rows) })
  j(404, {})
}

const COOKIE = 'sb-127-auth-token'
function chooser(res, { people, ai, back }) {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const href = k => esc(`/entra/${k}${back ? `?torna=${encodeURIComponent(back)}` : ''}`)
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(`<!DOCTYPE html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prova CasaZero</title>
<style>body{margin:0;background:#f4f3ef;color:#14312b;font:16px/1.5 system-ui,sans-serif}main{max-width:720px;margin:0 auto;padding:40px 20px}h1{margin:0 0 6px;font-size:32px}p{margin:0 0 18px;color:#4d665e}a.p{display:block;background:#fff;border:1px solid #d5dfd7;border-radius:14px;padding:15px 18px;margin:10px 0;text-decoration:none;color:inherit}a.p:hover,a.p:focus-visible{border-color:#0b5048;outline:0}a.p b{display:block;font-size:18px}a.p span{color:#4d665e;font-size:14px}h2{font-size:18px;margin:30px 0 8px}code{background:#e6ebe5;border-radius:5px;padding:2px 6px}</style>
<main><h1>Con chi vuoi entrare?</h1><p>Dati inventati, sul tuo computer. Per cambiare persona torna a questa pagina.</p>
${people.map(p => `<a class="p" href="${href(p.key)}"><b>${esc(p.name)}</b><span>${esc(p.what)}</span></a>`).join('')}${back ? `<a class="p" href="${href('nuovo')}"><b>Una persona nuova</b><span>Come chi riceve un invito e non ha ancora un account</span></a>` : ''}
<h2>Utile per la prova</h2><p><a href="/rapporto">Scarica il rapporto del tecnico inventato</a>, da caricare come amministratore.<br>AI: ${ai ? 'attiva, usa la tua chiave' : 'spenta. Per accenderla metti <code>ANTHROPIC_API_KEY</code> in <code>.env.local</code> e riavvia'}.</p></main></html>`)
}
/** Sessione finta nello stesso formato di Supabase. Vale solo per questo server. */
const session = userId => ({ access_token: tokenFor(userId), refresh_token: 'x', token_type: 'bearer', expires_in: 999999, expires_at: 4102444800, user: { id: userId, aud: 'authenticated' } })
async function enter(res, key, back) {
  const { app, people } = PAGE
  let who = people.find(x => x.key === key)?.id
  if (key === 'nuovo') { const k = Date.now().toString().slice(-6); who = (await db0.query(`insert into auth.users(email, raw_user_meta_data) values($1, $2::jsonb) returning id`, [`nuovo${k}@prova.test`, JSON.stringify({ full_name: `Nuovo Residente ${k.slice(-3)}` })])).rows[0].id }
  if (!who) return res.writeHead(404).end()
  // Ritorno solo verso l'app della prova, con il codice che l'app scambia per la sessione.
  if (back && back.startsWith(app + '/')) { const u = new URL(back); u.searchParams.set('code', who); return res.writeHead(302, { location: u.href }).end() }
  res.writeHead(302, { 'set-cookie': `${COOKIE}=base64-${Buffer.from(JSON.stringify(session(who))).toString('base64url')}; Path=/; SameSite=Lax`, location: app }).end()
}

export async function startSupabase({ db, files, port, app, people, report, ai }) {
  db0 = db; FILES = files; PAGE = { app, people, ai }
  BUCKETS = Object.fromEntries((await db.query('select * from storage.buckets')).rows.map(b => [b.id, b]))
  const handler = async (req, res) => {
    // Solo il proprio computer, anche se una pagina di un altro sito prova a puntare qui.
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host ?? '')) return res.writeHead(403).end()
    res.setHeader('access-control-allow-origin', app); res.setHeader('access-control-allow-headers', req.headers['access-control-request-headers'] ?? '*'); res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,HEAD')
    if (req.method === 'OPTIONS') return res.writeHead(204).end()
    const url = new URL(req.url, 'http://x'), raw = await body(req)
    try {
      if (url.pathname.startsWith('/rest/v1/')) await rest(req, res, url, raw)
      else if (url.pathname.startsWith('/auth/v1')) await auth(req, res, url, raw)
      else if (url.pathname.startsWith('/storage/v1/')) await storage(req, res, url, raw)
      else if (url.pathname === '/') chooser(res, PAGE)
      else if (url.pathname === '/rapporto') { res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="rapporto-ascensore.pdf"' }); res.end(fs.readFileSync(report)) }
      else if (url.pathname.startsWith('/entra/')) await enter(res, url.pathname.slice(7), url.searchParams.get('torna'))
      else res.writeHead(404).end()
    } catch (e) {
      console.error('[lab]', req.method, req.url.slice(0, 200), '->', e.code ?? '', e.message)
      if (!res.headersSent) { res.writeHead(e.status ?? (e.code === '42501' ? 403 : e.code === '23505' ? 409 : 400), { 'content-type': 'application/json' }); res.end(JSON.stringify({ code: e.code ?? 'XX', message: e.message, details: null, hint: null })) }
    }
  }
  const listen = host => new Promise((ok, ko) => { const s = http.createServer(handler); s.once('error', ko).listen(port, host, () => ok(s)) })
  const servers = [await listen('127.0.0.1')]
  // Su Windows "localhost" può voler dire ::1. Se IPv6 è spento basta il primo.
  try { servers.push(await listen('::1')) } catch { /* solo IPv4 */ }
  return { close: () => servers.forEach(s => s.close()) }
}
