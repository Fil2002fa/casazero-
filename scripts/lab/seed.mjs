// Dati inventati della prova sul PC. Nessuna persona, impresa o documento è reale.
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import * as RP from '@react-pdf/renderer'

const h = React.createElement
const U = (n, k = 0) => `${String(k).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`
export const ids = { B1: U(1, 1), B2: U(2, 1), R1: U(1, 2), R2: U(2, 2), R3: U(3, 2), impresa: U(1, 3), admin: U(2, 3), res1: U(3, 3), res2: U(4, 3), res3: U(5, 3), altra: U(6, 3), res9: U(7, 3) }
const unit = (r, n) => U(n, 10 + r)

export async function seed({ db, files, report }) {
  const q = (s, v) => db.query(s, v)
  await q(`insert into builders(id,name,contact_email,contact_phone) values($1,'Furlan Costruzioni (prova)','info@furlan.test','0422 000000'),($2,'Altra Impresa (prova)','info@altra.test',null)`, [ids.B1, ids.B2])
  await q(`insert into residences(id,builder_id,name,address) values($1,$4,'Residenza Magnolia','Via delle Prove 12, Treviso'),($2,$4,'Residenza Glicine','Via Inventata 3, Treviso'),($3,$5,'Residenza Altrui','Via Lontana 1, Udine')`, [ids.R1, ids.R2, ids.R3, ids.B1, ids.B2])
  // Foto di esempio della residenza (Unsplash, photo-1600607688969-a5bfcd646154). La Residenza Glicine resta senza.
  fs.mkdirSync(`${files}/residence-photos/${ids.R1}`, { recursive: true }); fs.copyFileSync(new URL('./residenza.jpg', import.meta.url), `${files}/residence-photos/${ids.R1}/esempio.jpg`)
  await q(`insert into storage.objects(bucket_id,name,metadata) values('residence-photos',$1,$2)`, [`${ids.R1}/esempio.jpg`, { mimetype: 'image/jpeg' }])
  await q(`update residences set photo_url=$2 where id=$1`, [ids.R1, `http://127.0.0.1:54399/storage/v1/object/public/residence-photos/${ids.R1}/esempio.jpg`])
  for (const [r, id, n] of [[1, ids.R1, 6], [2, ids.R2, 4], [3, ids.R3, 2]]) for (let i = 1; i <= n; i++) await q(`insert into units(id,residence_id,label,floor,delivery_date) values($1,$2,$3,$4,'2026-03-12')`, [unit(r, i), id, `Unità ${i}`, Math.ceil(i / 2)])
  for (const [id, email, name, role, b] of [[ids.impresa, 'impresa@prova.test', 'Marco Furlan', 'super_admin', ids.B1], [ids.admin, 'amministratore@prova.test', 'Laura Bettin', 'admin', ids.B1], [ids.res1, 'anna@prova.test', 'Anna Zanon', 'client', ids.B1], [ids.res2, 'paolo@prova.test', 'Paolo Rigo', 'client', ids.B1], [ids.res3, 'giulia@prova.test', 'Giulia Ferro', 'client', ids.B1], [ids.altra, 'altra@prova.test', 'Titolare Altrui', 'super_admin', ids.B2], [ids.res9, 'lontano@prova.test', 'Residente Altrui', 'client', ids.B2]]) {
    await q(`insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)`, [id, email, { full_name: name }])
    await q(`update profiles set role=$2, builder_id=$3, full_name=$4, phone=$5 where id=$1`, [id, role, b, name, role === 'client' ? '333 000000' + id.slice(-1) : null])
  }
  await q(`insert into admin_assignments(profile_id,residence_id) values($1,$2)`, [ids.admin, ids.R1])
  for (const [u, p] of [[unit(1, 1), ids.res1], [unit(1, 2), ids.res2], [unit(1, 5), ids.res3], [unit(3, 1), ids.res9]]) await q(`insert into unit_members(unit_id,profile_id,is_primary,started_at) values($1,$2,true,'2026-03-12')`, [u, p])
  await q(`update maintenance_templates set completion_mode = case when scope='unit' then 'residente' else 'amministratore' end::completion_mode where completion_mode is null`)
  await q(`insert into maintenance_items(template_id,residence_id,unit_id,next_due_date) select t.id,r.id,null, current_date + ((row_number() over ())::int*9-40) from maintenance_templates t cross join residences r where t.scope='condominium' and t.is_active`)
  await q(`insert into maintenance_items(template_id,residence_id,unit_id,next_due_date) select t.id,u.residence_id,u.id, current_date + ((row_number() over (partition by u.id order by t.title))::int*23-30) from maintenance_templates t cross join units u where t.scope='unit' and t.is_active`)
  const sup = {}
  for (const [k, n, ph, s] of [['t', 'Rossi Impianti (prova)', '0422 111111', ['termico', 'vmc', 'idrico_sanitario']], ['f', 'Serramenti Piave (prova)', '0422 222222', ['finiture']], ['e', 'Elettro Sile (prova)', null, ['elettrico']], ['a', 'Ascensori Marca (prova)', '0422 333333', ['ascensore']]]) {
    const id = (await q(`insert into suppliers(residence_id,builder_id,name,phone,email) values($1,$2,$3,$4,$5) returning id`, [ids.R1, ids.B1, n, ph, `info@${k}.test`])).rows[0].id; sup[k] = id
    for (const x of s) await q(`insert into supplier_installations(supplier_id,residence_id,sistema) values($1,$2,$3)`, [id, ids.R1, x])
  }
  // Una pianta disegnata, senza testo: serve anche a provare la ricerca su un PDF senza parole.
  const plan = () => RP.renderToBuffer(h(RP.Document, null, h(RP.Page, { size: 'A4', style: { padding: 60 } }, h(RP.Svg, { viewBox: '0 0 210 200', style: { width: 470, height: 448 } },
    [['M4 4h202v192H4z', 3], ['M4 92h70M100 92h106M118 4v60M118 88v4M92 92v44M92 162v34M150 92v40M150 158v38', 2], ['M74 92a26 26 0 0 1 26-26M118 64a24 24 0 0 1 24 24M92 136a26 26 0 0 0 26 26', 0.8]].map(([d, w], i) => h(RP.Path, { key: i, d, stroke: '#20302a', strokeWidth: w, fill: 'none' }))))))
  const pdf = pages => RP.renderToBuffer(h(RP.Document, null, pages.map((ls, i) => h(RP.Page, { key: i, size: 'A4', style: { padding: 48, fontSize: 11, lineHeight: 1.5 } }, ls.map((l, j) => h(RP.Text, { key: j, style: { marginBottom: 8, fontSize: j === 0 ? 15 : 11 } }, l))))))
  async function doc(title, file, cat, type, sistema, unitId, pages, extra = {}, fields = null, valid = null) {
    const buf = await (pages ? pdf(pages) : plan()), name = `${ids.R1}/${cat}/${file}`
    fs.mkdirSync(path.dirname(`${files}/documents/${name}`), { recursive: true }); fs.writeFileSync(`${files}/documents/${name}`, buf)
    await q(`insert into storage.objects(bucket_id,name,metadata) values('documents',$1,$2)`, [name, { mimetype: 'application/pdf', size: buf.length }])
    const id = (await q(`insert into documents(residence_id,unit_id,category,title,storage_path,file_name,file_date,doc_type,sistema,classification_status,extracted_metadata,uploaded_by) values($1,$2,$3,$4,$5,$6,'2026-03-10',$7,$8,'completata',$9,$10) returning id`, [ids.R1, unitId, cat, title, name, file, type, sistema, extra, ids.impresa])).rows[0].id
    if (fields) await q(`insert into document_extractions(document_id,for_doc_type,status,document_date,fields,valid_until) values($1,$2,'completata','2026-03-10',$3,$4)`, [id, type, fields, valid])
    return id
  }
  await doc('Manuale ventilazione VMC', 'manuale-vmc.pdf', 'tecnici', 'manuale', 'vmc', null, [
    ['Unità di ventilazione AriaPura 200. Manuale per chi abita la casa', 'L\'unità rinnova l\'aria dell\'appartamento giorno e notte. Non va mai spenta: senza ricambio d\'aria aumenta l\'umidità e può comparire la muffa.', 'L\'unità si trova nel controsoffitto del bagno di servizio. Il comando a parete è in corridoio.'],
    ['Pulizia e sostituzione dei filtri', 'Controlla i filtri ogni 3 mesi. Quando sul comando si accende la spia arancione, i filtri vanno puliti.', '1. Premi il tasto di pausa sul comando a parete. 2. Apri lo sportello tirando le due linguette. 3. Sfila i due filtri. 4. Passa l\'aspirapolvere sul lato grigio, senza acqua. 5. Rimetti i filtri con la freccia verso l\'interno.', 'I filtri si sostituiscono una volta all\'anno. Ricambio: filtro F7, codice AP-200-F7.'],
    ['Rumori e guasti', 'Un fischio continuo indica di solito un filtro sporco o montato al contrario.', 'Se la spia è rossa non aprire l\'unità: chiama l\'assistenza al numero 800 000 000.'],
  ])
  await doc('DiCo impianto termico unità 1', 'dico-termico-u1.pdf', 'conformita', 'dich_conformita_dm37', 'termico', unit(1, 1), [['Dichiarazione di conformità dell\'impianto alla regola dell\'arte', 'L\'impresa Rossi Impianti (prova) dichiara che l\'impianto di riscaldamento a pavimento con pompa di calore TermoVerde 6, a servizio dell\'Unità 1, è stato realizzato in modo conforme alla regola dell\'arte.', 'Potenza termica nominale 6 kW. Pressione di esercizio dell\'impianto: tra 1,2 e 1,8 bar.', 'Data: 10 marzo 2026']], { ragione_sociale_installatore: 'Rossi Impianti (prova)' })
  const dico = await doc('DiCo impianto elettrico unità 5', 'dico-elettrico-u5.pdf', 'conformita', 'dich_conformita_dm37', 'elettrico', unit(1, 5), [['Dichiarazione di conformità dell\'impianto alla regola dell\'arte', 'L\'impresa Elettro Sile (prova) dichiara che l\'impianto elettrico a servizio dell\'Unità 5 è stato realizzato in modo conforme alla regola dell\'arte.', 'Data: 10 marzo 2026']], { ragione_sociale_installatore: 'Elettro Sile (prova)' })
  await q(`update supplier_installations set source='documento', source_document_id=$1 where supplier_id=$2 and sistema='elettrico'`, [dico, sup.e])
  await doc('DiCo fotovoltaico unità 5', 'dico-fotovoltaico-u5.pdf', 'conformita', 'dich_conformita_dm37', 'fotovoltaico', unit(1, 5), [['Dichiarazione di conformità dell\'impianto alla regola dell\'arte', 'L\'impresa Sole Energia (prova) dichiara che l\'impianto fotovoltaico a servizio dell\'Unità 5 è stato realizzato in modo conforme alla regola dell\'arte.', 'Data: 10 marzo 2026']], { ragione_sociale_installatore: 'Sole Energia (prova)' })
  await doc('Garanzia serramenti', 'garanzia-serramenti.pdf', 'tecnici', 'garanzia', 'finiture', null, [['Certificato di garanzia dei serramenti', 'Serramenti Piave (prova) garantisce i serramenti in PVC installati nella Residenza Magnolia per 10 anni dalla data di posa.', 'La garanzia copre il funzionamento della ferramenta e la tenuta dei vetri camera. Sono escluse le guarnizioni soggette a usura.', 'Lubrificare la ferramenta una volta all\'anno con olio privo di acidi.']], {}, { inizio: '2026-03-10', durata_anni: 10, oggetto: 'Serramenti in PVC', rilasciata_da: 'Serramenti Piave (prova)' }, '2036-03-10')
  await doc('APE unità 1', 'ape-u1.pdf', 'energetici', 'ape', null, unit(1, 1), [['Attestato di prestazione energetica, Unità 1', 'Classe energetica A3. Valido fino al 9 marzo 2036.']], {}, { classe_energetica: 'A3', valida_fino_al: '2036-03-09' }, '2036-03-09')
  await doc('APE unità 2', 'ape-u2.pdf', 'energetici', 'ape', null, unit(1, 2), [['Attestato di prestazione energetica, Unità 2', 'Classe energetica B. Codice riservato dell\'Unità 2: PAPPAGALLO. La pompa di calore dell\'Unità 2 ha i filtri nel sottotetto.']], {}, { classe_energetica: 'B', valida_fino_al: '2036-03-09' }, '2036-03-09')
  await doc('Planimetria scansionata', 'planimetria-scansione.pdf', 'proprieta', 'planimetria_catastale', null, unit(1, 1), null)
  fs.writeFileSync(report, await pdf([['Ascensori Marca (prova). Rapporto di intervento n. 4471', 'Cliente: Condominio Residenza Magnolia, Via delle Prove 12, Treviso', 'Data intervento: 18 dicembre 2026. Tecnico: Diego Sartor', 'Tipo di intervento: manutenzione ordinaria semestrale impianto ascensore, matricola TV-0000-26.', 'Operazioni eseguite: controllo funi e freni, lubrificazione guide, prova del dispositivo di emergenza e della comunicazione bidirezionale.'], ['Esito: impianto in funzione, con osservazioni.', 'Osservazioni: la fotocellula della porta al piano 2 interviene in ritardo. Sostituire entro 30 giorni.', 'Prossima visita prevista: 18 giugno 2027.', 'Importo intervento: 240,00 euro + IVA']]))
  // Qualche segnalazione già aperta, così le liste non sono vuote.
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
  const add = async (u, by, role, name, scope, place, text) => (await q(`select ticket_id id from czero_ticket_create(null,$1::uuid,$2::uuid,$2::uuid,$3::user_role,$4,'portale',$5,$6,$7,'{}')`, [u, by, role, name, scope, place, text])).rows[0].id
  const act = (id, ev, from, to, who, role, name, data = {}) => q(`select czero_ticket_act($1::uuid,$2,$3,$4,$5::uuid,$6::user_role,$7,$8::jsonb)`, [id, ev, from, to, who, role, name, data])
  const imp = [ids.impresa, 'super_admin', 'Marco Furlan'], anna = [unit(1, 1), ids.res1, 'client', 'Anna Zanon'], paolo = [unit(1, 2), ids.res2, 'client', 'Paolo Rigo'], giulia = [unit(1, 5), ids.res3, 'client', 'Giulia Ferro']
  // Anna: visita confermata e una domanda a cui rispondere.
  const t1 = await add(...anna, 'appartamento', 'Bagno', 'Perde il lavandino')
  const slot = (n, dalle, alle) => ({ data: day(n), dalle, alle })
  await act(t1, 'incaricato', 'nuova', 'in_lavorazione', ...imp, { incaricato: 'Rossi Impianti (prova)', telefono: '0422 111111' })
  await act(t1, 'orari_proposti', 'in_lavorazione', 'in_lavorazione', ...imp, { fasce: [slot(2, '18:00', '20:00'), slot(3, '09:00', '11:00')], rispondi_entro: day(1) })
  await act(t1, 'orario_scelto', 'in_lavorazione', 'in_lavorazione', ids.res1, 'client', 'Anna Zanon', { fascia: slot(2, '18:00', '20:00') })
  await act(t1, 'domanda', 'in_lavorazione', 'in_lavorazione', ...imp, { testo: 'Mi mandi una foto del tubo sotto il lavandino?' })
  // Paolo: tre orari tra cui scegliere. Giulia: appena arrivata, con una ditta da proporre.
  const t2 = await add(...paolo, 'appartamento', 'Cucina', 'La porta della cucina striscia sul pavimento')
  await act(t2, 'orari_proposti', 'nuova', 'in_lavorazione', ...imp, { fasce: [slot(3, '09:00', '11:00'), slot(3, '14:00', '16:00'), slot(4, '18:00', '20:00')], rispondi_entro: day(2) })
  await add(...giulia, 'appartamento', 'Camera', 'La presa vicino al letto non funziona')
  await add(...anna, 'parti_comuni', 'Garage comune', 'Acqua dal soffitto del garage vicino al posto 1')
  await add(...paolo, 'parti_comuni', 'Garage comune', 'Gocciola vicino al mio posto auto numero 2')
  await add(...giulia, 'parti_comuni', 'Ascensore', 'La luce della cabina non va')
  // Due voci comuni già in ritardo: l'amministratore ha qualcosa da prendere in carico.
  await q(`update maintenance_items i set next_due_date=current_date-12, status='scaduta' from maintenance_templates t where t.id=i.template_id and t.title in ('Verifica lucernari','Verifica linee vita') and i.residence_id=$1`, [ids.R1])
  await q(`update maintenance_items i set status='in_corso' from maintenance_templates t where t.id=i.template_id and t.title like 'Manutenzione ordinaria ascensore%' and i.residence_id=$1`, [ids.R1])
}
