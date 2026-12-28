// CasaZero — verifica delle regole delle segnalazioni (src/lib/tickets.ts).
// Uso: npm run verify:tickets. exit 0 = ok, 1 = caso divergente, 2 = import fallito.
import { register } from 'node:module'
register('./ts-resolve-hooks.mjs', import.meta.url)
let T
try { T = await import(new URL('../src/lib/tickets.ts', import.meta.url).href) } catch (e) { console.error(e); process.exit(2) }
const V = await import(new URL('../src/lib/ticket-visits.ts', import.meta.url).href)
let failed = 0
const eq = (l, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${l}${ok ? '' : ` got ${JSON.stringify(g)} want ${JSON.stringify(w)}`}`) }

const S = await import(new URL('../src/lib/ticket-supplier.ts', import.meta.url).href)
const good = { spot: 'Cucina', description: 'Perde il rubinetto' }
const place = (spot, detail) => { const d = T.parseTicketDraft({ ...good, spot, detail }).draft; return [d.scope, d.place] }
eq('luogo e punto preciso', [place('Cucina'), place('Bagno', ' vicino  alla doccia '), place('Altro', 'corridoio'), place('Altro'), place('Parti comuni', 'garage'), place('Parti comuni')], [['appartamento', 'Cucina'], ['appartamento', 'Bagno, vicino alla doccia'], ['appartamento', 'corridoio'], ['appartamento', 'Altro'], ['parti_comuni', 'garage'], ['parti_comuni', 'Altro']])
eq('luogo inventato rifiutato', T.parseTicketDraft({ ...good, spot: 'Ascensore' }).ok, false)
eq('titolo dalla descrizione', [T.ticketHeadline({ description: 'Perde il lavandino. Da ieri sera.' }), T.ticketHeadline({ description: 'Perde il lavandino' }), T.ticketHeadline({ description: 'Da qualche giorno quando apro il rubinetto della cucina si sente un rumore forte nel muro' })], ['Perde il lavandino', 'Perde il lavandino', 'Da qualche giorno quando apro il rubinetto della cucina si sente un…'])
eq('descrizione vuota rifiutata', T.parseTicketDraft({ ...good, description: '  \n ' }).ok, false)
eq('testo tagliato al massimo', T.cleanTicketText('a'.repeat(5000)).length, 1000)
eq('caratteri di controllo via, a capo tenuto', T.cleanTicketText('a\u0000\u202eb\r\nc'), 'a b\nc')
eq('risolvi solo da in lavorazione', ['nuova', 'in_lavorazione', 'risolta', 'respinta'].map(s => T.canStaffDo('risolta', s)), [false, true, false, false])
eq('respingi solo da aperta', ['nuova', 'in_lavorazione', 'risolta', 'respinta'].map(s => T.canStaffDo('respinta', s)), [true, true, false, false])
eq('azione inventata rifiutata', [T.isStaffAction('toString'), T.isStaffAction('confermata')], [false, false])
eq('conferma una volta sola', [T.awaitsConfirmation({ status: 'risolta', confirmed_at: null, has_resident: true }), T.awaitsConfirmation({ status: 'risolta', confirmed_at: 'x' }), T.awaitsConfirmation({ status: 'nuova', confirmed_at: null })], [true, false, false])
eq('fascia valida', [['2026-12-28', '09:30', '11:00'], ['2026-12-23', '09:30', '11:00'], ['2026-02-31', '09:30', '11:00'], ['2026-12-28', '11:00', '09:30'], ['2026-12-28', '23:00', '25:00'], [null, '', '']].map(([data, dalle, alle]) => V.isValidSlot({ data, dalle, alle }, '2026-12-24T10:00')), [true, false, false, false, false, false])
const T0 = '2026-12-24T10:00' // giovedì
const r = (id, status, created, extra = {}) => ({ id, status, created_at: `${created}T09:00:00Z`, updated_at: `${created}T09:00:00Z`, confirmed_at: null, has_resident: true, appointment_date: null, appointment_time: null, appointment_end: null, visit_state: null, visit_slots: null, visit_reply_by: null, visit_access: true, change_slot: null, question: null, question_by: null, question_at: null, resident_news: null, reopened: false, next_action: null, next_action_date: null, ...extra })
eq('giorni feriali, il weekend non conta', [T.workingDaysSince('2026-12-18', '2026-12-21'), T.workingDaysSince('2026-12-24', '2026-12-24'), T.workingDaysSince('2026-12-21', '2026-12-24')], [1, 0, 3])
const rows = [
  r('nuova', 'nuova', '2026-12-22'), r('nuova-ferma', 'nuova', '2026-12-21'),
  r('senza', 'in_lavorazione', '2026-12-20'),
  r('ok', 'in_lavorazione', '2026-12-20', { next_action: 'Sopralluogo', next_action_date: '2026-12-28' }),
  r('tardi', 'in_lavorazione', '2026-12-19', { visit_state: 'confermata', appointment_date: '2026-12-23', appointment_time: '09:00', appointment_end: '11:00' }),
  r('conf', 'risolta', '2026-12-10'), r('chiusa', 'risolta', '2026-12-10', { confirmed_at: 'x' }), r('no', 'respinta', '2026-12-11'),
]
eq('gruppo di ogni segnalazione', rows.map(x => T.queueKey(x, T0)), ['da_prendere', 'in_ritardo', 'da_fare', 'in_corso', 'in_ritardo', 'da_confermare', 'chiuse', 'chiuse'])
eq('risolta senza residente = chiusa', T.queueKey(r('x', 'risolta', '2026-12-24', { has_resident: false }), T0), 'chiuse')
eq('ordine della coda', T.sortQueue(rows, T0).map(x => x.id), ['tardi', 'nuova-ferma', 'nuova', 'senza', 'ok', 'conf', 'no', 'chiusa'])
eq('perché è in ritardo', [rows[1], rows[4]].map(x => T.staffView(x, T0).text), ['Senza risposta da 3 giorni lavorativi', 'Registra com’è andata la visita del 23 dic 2026'])
const w = extra => r('x', 'in_lavorazione', '2026-12-24', extra)
const conf = { visit_state: 'confermata', appointment_date: '2026-12-30', appointment_time: '09:00', appointment_end: '11:00' }
eq('la visita non sparisce dietro un aggiornamento più vicino', T.residentLine(w({ ...conf, next_action: 'ricambio', next_action_date: '2026-12-26' }), T0), 'Visita mercoledì 30 dicembre, dalle 9 alle 11')
const slot = { data: '2026-12-29', dalle: '09:00', alle: '11:00' }
const prop = { visit_state: 'proposta', visit_slots: [slot], visit_reply_by: '2026-12-28' }
eq('gruppi della visita', [prop, { ...prop, visit_reply_by: '2026-12-23' }, { visit_state: 'alternativa', visit_slots: [slot] }, conf, { ...conf, appointment_date: '2026-12-24' }, { visit_state: 'da_riprogrammare' }, { reopened: true }].map(x => T.queueKey(w(x), T0)), ['in_corso', 'da_fare', 'da_fare', 'in_corso', 'da_fare', 'da_fare', 'da_fare'])
eq('il promemoria riporta in evidenza', ['2026-12-23', '2026-12-24', '2026-12-28'].map(due_date => T.queueKey(w({ reminder: { text: 'Chiamare', due_date } }), T0)), ['da_fare', 'da_fare', 'in_corso'])
eq('il promemoria non copre lo stato', T.staffView(w({ ...conf, reminder: { text: 'Chiamare', due_date: '2026-12-24' } }), T0), { queue: 'da_fare', text: 'Visita mercoledì 30 dicembre, dalle 9 alle 11', when: '2026-12-30' })
eq('come si legge il promemoria', ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28'].map(due_date => T.reminderView({ text: 'x', due_date }, T0)).map(v => [v.day, v.late]), [['Mercoledì 23 dicembre', true], ['Oggi', false], ['Domani', false], ['Lunedì 28 dicembre', false]])
eq('chiusa senza intervento: né proposta né visita futura', [prop, conf, { ...conf, appointment_date: '2026-12-24' }, {}].map(x => T.closeBlock(w(x), T0) === null), [false, false, true, true])
eq('lavoro già fatto: anche prima della visita', [prop, conf].map(x => T.closeBlock(w(x), T0, 'risolta') === null), [false, true])
const s2 = { ...slot, data: '2026-12-30' }, s3 = { ...slot, data: '2026-12-31' }, s4 = { ...slot, dalle: '15:00', alle: '16:00' }
eq('orari da proporre: da uno a tre, diversi, da domani', [[slot], [slot, s2, s3], [slot, s2, s3, s4], [slot, slot], [{ ...slot, data: '2026-12-24', dalle: '15:00', alle: '16:00' }], []].map(slots => T.parseStaffAction('orari_proposti', { slots }, T0).ok), [true, true, false, false, false, false])
eq('risponde entro il giorno prima del primo orario', T.parseStaffAction('orari_proposti', { slots: [s3, slot] }, T0).data.rispondi_entro, '2026-12-28')
const asked = { question: 'Mi mandi una foto?', question_by: 'Marco Furlan', question_at: '2026-12-24T08:00:00Z', residentName: 'Anna Zanon' }
eq('domanda aperta: aspetta il residente', [T.staffView(w(asked), T0).queue, T.staffView(w(asked), T0).text, T.residentTurn(w(asked), T0), T.residentAsk(w(asked), T0)], ['in_corso', 'Aspetti la risposta di Anna', true, 'Marco ti ha fatto una domanda'])
eq('domanda ferma da giorni torna da fare', T.queueKey(w({ ...asked, question_at: '2026-12-18T08:00:00Z' }), T0), 'da_fare')
eq('domanda e visita, due righe diverse', T.residentLines(w({ ...asked, ...conf }), T0), { main: 'Visita mercoledì 30 dicembre, dalle 9 alle 11', ask: 'Marco ti ha fatto una domanda' })
eq('novità del residente in cima', ['risposta', 'aggiornamento'].map(resident_news => T.staffView(w({ ...conf, resident_news, residentName: 'Anna Zanon' }), T0).text), ['Anna ha risposto', 'Anna ha aggiunto un aggiornamento'])
eq('cambio chiesto: la visita resta, ma tocca a chi segue', [T.queueKey(w({ ...conf, change_slot: slot }), T0), V.visitOf(w({ ...conf, change_slot: slot }), T0)], ['da_fare', 'confermata'])
eq('ora che si sposta di mezz’ora', [V.stepHour('09:00', 30), V.stepHour('09:00', -30), V.stepHour('22:00', 30), V.stepHour('06:00', -30), V.stepHour('', 30)], ['09:30', '08:30', '22:00', '06:00', '09:00'])
eq('ora scritta a mano', ['9', '930', '18.30', '18:30', '25', 'boh', ''].map(V.readHour), ['09:00', '09:30', '18:30', '18:30', null, null, null])
eq('ditta: telefono facoltativo e ripulito', [T.parseStaffAction('incaricato', { text: ' Rossi  Srl ', phone: '333 / 123-4567' }, T0), T.parseStaffAction('incaricato', { text: 'R' }, T0).ok], [{ ok: true, data: { incaricato: 'Rossi Srl', telefono: '333 1234567' } }, false])
eq('impianto capito dal testo', ['Perde il lavandino', 'La presa non funziona', 'La finestra non chiude', 'Termosifone freddo', 'Boh'].map(S.guessSistema), ['idrico_sanitario', 'elettrico', 'finiture', 'termico', null])
const L = (name, sistema) => ({ name, phone: null, sistema, fromDocument: false, documentUrl: null })
const pick = here => { const c = S.supplierChoices({ sistema: 'elettrico', here, others: [{ name: 'Zeta', phone: null }, { name: 'A', phone: null }] }); return [c.suggested?.name ?? null, c.here.map(x => x.name), c.others.map(x => x.name)] }
eq('una ditta sola si propone, due no', [pick([L('A', 'elettrico'), L('B', 'gas')]), pick([L('A', 'elettrico'), L('B', 'elettrico')])], [['A', ['B'], ['Zeta']], [null, ['A', 'B'], ['Zeta']]])
eq('il residente sposta solo prima della visita', ['confermata', 'da_verificare', 'proposta', 'nessuna'].map(v => V.canResidentDo('orario_alternativo', v, true, false)), [true, false, true, false])
eq('niente cambio se non serve la sua presenza', V.canResidentDo('orario_alternativo', 'confermata', false, false), false)
eq('mezzanotte italiana', V.nowIT(new Date('2026-12-24T23:05:00Z')), '2026-12-25T00:05')
eq('una chiusa non ha prossima azione', T.staffView(r('x', 'risolta', '2026-12-24', conf), T0).text, null)
eq('chi segue e chi guarda', [['impresa', 'super_admin'], ['impresa', 'admin'], ['amministratore', 'admin'], ['amministratore', 'client']].map(([h, ro]) => T.canHandle({ handler: h }, ro)), [true, false, true, false])
eq('respinta senza motivo rifiutata', T.parseStaffAction('respinta', { text: 'no' }, T0).ok, false)
eq('prossima azione nel passato rifiutata', T.parseStaffAction('prossima_azione', { text: 'Chiamare', date: '2026-12-23' }, T0).ok, false)
eq('prossima azione valida', T.parseStaffAction('prossima_azione', { text: ' Chiamare  il\nsig. Rossi ', date: '2026-12-28' }, T0), { ok: true, data: { azione: 'Chiamare il sig. Rossi', data: '2026-12-28' } })
eq('eventi interni nascosti al residente', T.residentEvents([{ event_type: 'creata' }, { event_type: 'collegata' }, { event_type: 'promemoria_impostato' }, { event_type: 'incaricato' }, { event_type: 'novita_vista' }, { event_type: 'risolta' }]).length, 2)
eq('stato per il residente', T.ticketStatusView({ status: 'risolta', has_resident: true, confirmed_at: null }, 'residente', T0).label, 'Serve la tua conferma')
eq('ora italiana, inverno e estate', [T.formatInstantIT('2026-12-24T23:30:00Z'), T.formatInstantIT('2026-07-01T10:00:00Z')], ['25 dic 2026, 00:30', '1 lug 2026, 12:00'])
if (failed) { console.error(`${failed} casi divergenti`); process.exit(1) }
console.log('Tutti i casi ok')
