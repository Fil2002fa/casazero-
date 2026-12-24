// CasaZero — verifica delle regole delle segnalazioni (src/lib/tickets.ts).
// Uso: npm run verify:tickets. exit 0 = ok, 1 = caso divergente, 2 = import fallito.
import { register } from 'node:module'
register('./ts-resolve-hooks.mjs', import.meta.url)
let T
try { T = await import(new URL('../src/lib/tickets.ts', import.meta.url).href) } catch (e) { console.error(e); process.exit(2) }
let failed = 0
const eq = (l, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${l}${ok ? '' : ` got ${JSON.stringify(g)} want ${JSON.stringify(w)}`}`) }

const good = { scope: 'appartamento', place: 'Cucina', description: 'Perde il rubinetto' }
eq('bozza valida', T.parseTicketDraft(good).ok, true)
eq('luogo di un altro ambito rifiutato', T.parseTicketDraft({ ...good, place: 'Ascensore' }).ok, false)
eq('descrizione vuota rifiutata', T.parseTicketDraft({ ...good, description: '  \n ' }).ok, false)
eq('testo tagliato al massimo', T.cleanTicketText('a'.repeat(5000)).length, 1000)
eq('caratteri di controllo via, a capo tenuto', T.cleanTicketText('a\u0000\u202eb\r\nc'), 'a b\nc')
eq('risolvi solo da in lavorazione', ['nuova', 'in_lavorazione', 'risolta', 'respinta'].map(s => T.canStaffDo('risolta', s)), [false, true, false, false])
eq('respingi solo da aperta', ['nuova', 'in_lavorazione', 'risolta', 'respinta'].map(s => T.canStaffDo('respinta', s)), [true, true, false, false])
eq('azione inventata rifiutata', [T.isStaffAction('toString'), T.isStaffAction('confermata')], [false, false])
eq('conferma una volta sola', [T.awaitsConfirmation({ status: 'risolta', confirmed_at: null, has_resident: true }), T.awaitsConfirmation({ status: 'risolta', confirmed_at: 'x' }), T.awaitsConfirmation({ status: 'nuova', confirmed_at: null })], [true, false, false])
eq('appuntamento', [['2026-12-28', '09:30'], ['2026-12-23', '09:30'], ['2026-02-31', '09:30'], ['2026-12-28', '25:00'], [null, '']].map(([d, t]) => T.isValidAppointment(d, t, '2026-12-24')), [true, false, false, false, false])
const T0 = '2026-12-24' // giovedì
const r = (id, status, created, extra = {}) => ({ id, status, created_at: `${created}T09:00:00Z`, updated_at: `${created}T09:00:00Z`, confirmed_at: null, has_resident: true, appointment_date: null, appointment_time: null, next_action: null, next_action_date: null, ...extra })
eq('giorni feriali, il weekend non conta', [T.workingDaysSince('2026-12-18', '2026-12-21'), T.workingDaysSince('2026-12-24', '2026-12-24'), T.workingDaysSince('2026-12-21', '2026-12-24')], [1, 0, 3])
const rows = [
  r('nuova', 'nuova', '2026-12-22'), r('nuova-ferma', 'nuova', '2026-12-21'),
  r('senza', 'in_lavorazione', '2026-12-20'),
  r('ok', 'in_lavorazione', '2026-12-20', { next_action: 'Sopralluogo', next_action_date: '2026-12-24' }),
  r('tardi', 'in_lavorazione', '2026-12-19', { appointment_date: '2026-12-23', appointment_time: '09:00' }),
  r('conf', 'risolta', '2026-12-10'), r('chiusa', 'risolta', '2026-12-10', { confirmed_at: 'x' }), r('no', 'respinta', '2026-12-11'),
]
eq('gruppo di ogni segnalazione', rows.map(x => T.queueKey(x, T0)), ['da_prendere', 'in_ritardo', 'senza_azione', 'in_corso', 'in_ritardo', 'da_confermare', 'chiuse', 'chiuse'])
eq('risolta senza residente = chiusa', T.queueKey(r('x', 'risolta', T0, { has_resident: false }), T0), 'chiuse')
eq('ordine della coda', T.sortQueue(rows, T0).map(x => x.id), ['tardi', 'nuova-ferma', 'nuova', 'senza', 'ok', 'conf', 'no', 'chiusa'])
eq('perché è in ritardo', [T.lateReason(rows[1], T0), T.lateReason(rows[4], T0), T.lateReason(rows[3], T0)], ['Senza risposta da 3 giorni lavorativi', 'Appuntamento alle 09:00 previsto il 23 dic 2026', null])
eq('la data più vicina vince', T.nextStep(r('x', 'in_lavorazione', T0, { appointment_date: '2026-12-30', next_action: 'Chiamare', next_action_date: '2026-12-26' })).text, 'Chiamare')
eq('una chiusa non ha prossima azione', T.nextStep(r('x', 'risolta', T0, { appointment_date: '2026-12-30' })), null)
eq('chi segue e chi guarda', [['impresa', 'super_admin'], ['impresa', 'admin'], ['amministratore', 'admin'], ['amministratore', 'client']].map(([h, ro]) => T.canHandle({ handler: h }, ro)), [true, false, true, false])
eq('respinta senza motivo rifiutata', T.parseStaffAction('respinta', { text: 'no' }, T0).ok, false)
eq('prossima azione nel passato rifiutata', T.parseStaffAction('prossima_azione', { text: 'Chiamare', date: '2026-12-23' }, T0).ok, false)
eq('prossima azione valida', T.parseStaffAction('prossima_azione', { text: ' Chiamare  il\nsig. Rossi ', date: '2026-12-28' }, T0), { ok: true, data: { azione: 'Chiamare il sig. Rossi', data: '2026-12-28' } })
eq('eventi interni nascosti al residente', T.residentEvents([{ event_type: 'creata' }, { event_type: 'collegata' }, { event_type: 'impianto_indicato' }, { event_type: 'risolta' }]).length, 2)
eq('stato per il residente', T.ticketStatusView({ status: 'risolta', has_resident: true, confirmed_at: null, appointment_date: null }, 'residente').label, 'Serve la tua conferma')
eq('ora italiana, inverno e estate', [T.formatInstantIT('2026-12-24T23:30:00Z'), T.formatInstantIT('2026-07-01T10:00:00Z')], ['25 dic 2026, 00:30', '1 lug 2026, 12:00'])
if (failed) { console.error(`${failed} casi divergenti`); process.exit(1) }
console.log('Tutti i casi ok')
