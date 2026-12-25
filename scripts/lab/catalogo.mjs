// Il catalogo della prova uguale a quello vero. Le migrazioni raccontano la storia
// a partire dal vecchio seed.sql (27 voci, id casuali); il catalogo corrente è stato
// poi corretto a mano sul database. Testi, guide e documenti attesi si agganciano
// agli id veri: senza questo passaggio la prova mostrerebbe voci superate.
// Fonte di titoli, frequenze e modalità: docs/catalogo-manutenzioni-v2.md.
// [id, titolo nella storia, titolo corrente, mesi, modalità, tipo] · null = com'è
const VOCI = [
  ['d9b03bd4-761e-4ffa-9739-4308736b3c8f', 'Pulizia grondaie e canali di gronda', 'Pulizia e controllo grondaie e canali di gronda', 12, 'amministratore', 'B'],
  ['f0c52720-b654-4e9b-916f-aae267001738', 'Controllo manto di copertura (giugno)', 'Controllo manto di copertura', 12, 'amministratore', 'B'],
  ['b95a07e2-0000-4000-8000-000000000000', 'Verifica lucernari', 'Verifica lucernari', 12, 'amministratore', 'B'],
  ['3fb467a8-157a-4c31-88f5-2d8dd61f7527', 'Controllo antenna TV/parabola', 'Controllo antenna / parabola condominiale', 12, 'amministratore', 'B'],
  ['010214e7-7058-4d5d-a70c-69654aa66fa0', 'VMC: sostituzione filtri', 'Sostituzione filtri VMC', 12, 'residente', 'B'],
  ['70b3f1dd-f0ad-427c-9d38-f99143900778', 'VMC: pulizia condotti', 'Pulizia condotti VMC', 36, 'residente', 'B'],
  ['1059026c-e1d2-4dc0-8154-9c2f1dba75ee', 'Condotti evacuazione vapori di cottura', 'Pulizia condotti / cappa cucina', 12, 'residente', 'B'],
  ['fc529672-3045-4799-8a10-01614a2a1dc3', 'Pressione vasi di espansione', 'Manutenzione impianto climatizzazione / pompa di calore', 12, 'residente', 'B'],
  ['13a27be8-4964-494c-9cf3-99df52154079', 'Pulizia filtri unità interne A/C', 'Pulizia filtri climatizzatore', 6, 'promemoria', 'C'],
  ['d6e71a15-6d8c-4c5c-88ed-f9f4c105f321', 'Test differenziale impianto elettrico', 'Test del differenziale (tasto T)', 6, 'promemoria', 'C'],
  ['4a74e428-62dc-436f-813f-eb58ddfa9bfe', 'Verifica messa a terra condominiale', 'Verifica impianto di terra parti comuni', 60, 'amministratore', 'B'],
  ['7296f859-9ad6-45bb-8d1a-298f93a50146', 'Integrità moduli FV + pulizia', 'Manutenzione impianto fotovoltaico', 12, 'amministratore', 'B'],
  ['132b0e68-61e1-420b-adc6-e54703f49415', 'Controllo serramenti', 'Controllo e lubrificazione serramenti', 12, 'residente', 'B'],
  ['1fd67a1e-8381-4ddc-b383-25739150dca2', 'Verifica linee vita', 'Verifica linee vita', 12, 'amministratore', 'A'],
  ['1e40bc1e-0000-4000-8000-000000000000', 'Fosse biologiche e condensa grassi: pulizia', 'Pulizia fosse biologiche / vasca condensa grassi', 6, 'amministratore', 'B'],
  ['225cc536-e8c0-4ffc-8c77-4643c8311504', 'Pozzetti di ispezione e condotte: pulizia', 'Pulizia pozzetti e condotte di scarico', 12, 'amministratore', 'B'],
  ['26be7f69-8042-48bb-9fd5-549c7ec93cc3', 'Imbiancatura interni (pittura semi-lavabile)', 'Imbiancatura interni', 36, 'promemoria', 'C'],
  ['b91b78f3-0000-4000-8000-000000000000', 'Pulizia muri esterni', 'Pulizia muri esterni', 24, 'amministratore', 'C'],
  ['04768c36-0000-4000-8000-000000000000', 'Trattamento idrorepellente muri esterni', 'Trattamento idrorepellente muri esterni', 60, 'amministratore', 'C'],
  ['a47686ee-3f1d-4721-a3f6-6e4c282fdb0d', 'Manutenzione ordinaria ascensore (dispositivi di sicurezza)', 'Manutenzione ordinaria ascensore (dispositivi di sicurezza)', null, null, null],
  ['d582bfad-41c4-4823-9a40-26e6c3acbf92', 'Verifica periodica biennale ascensore', 'Verifica periodica biennale ascensore', null, null, null],
  ['08d73253-7cd3-42bf-9676-52267bfeeb90', 'Manutenzione caldaia / impianto termico', 'Manutenzione caldaia / impianto termico', null, null, null],
  ['55ed1153-d229-4587-8959-d945a9cc344a', 'Controllo efficienza energetica caldaia (RCEE e bollino)', 'Controllo efficienza energetica caldaia (RCEE e bollino)', null, null, null],
  ['fc20e159-4b1b-4a71-8d25-f1c70b16d9a0', 'Controllo periodico estintori', 'Controllo periodico estintori', null, null, null],
  ['b25e9c86-9e90-47ee-afce-f89db3fe50c4', 'Controllo rete idranti e naspi', 'Controllo rete idranti e naspi', null, null, null],
  ['18452296-fccb-491b-a27b-34fb0bd02214', 'Controllo porte tagliafuoco REI e maniglioni antipanico', 'Controllo porte tagliafuoco REI e maniglioni antipanico', null, null, null],
  ['4390667e-4a6e-4d6d-8f54-f7e996b4513b', 'Verifica illuminazione di emergenza', 'Verifica illuminazione di emergenza', null, null, null],
  ['dbe47b50-413c-45e8-80e2-2aa65024fef0', 'Manutenzione impianto rivelazione incendi (IRAI)', 'Manutenzione impianto rivelazione incendi (IRAI)', null, null, null],
  ['8b0ca75c-14c4-40fa-a846-121aa5b22ad9', 'Manutenzione evacuatori di fumo e calore (EFC)', 'Manutenzione evacuatori di fumo e calore (EFC)', null, null, null],
  ['ad4d4154-0000-4000-8000-000000000000', 'Pulizia e sanificazione serbatoi e autoclave acqua potabile', 'Pulizia e sanificazione serbatoi e autoclave acqua potabile', null, null, null],
  ['b6525a25-e227-4c81-8942-3c7bca20d82f', 'Verifica funzionale autoclave', 'Verifica funzionale autoclave', null, null, null],
  ['c65893f9-0000-4000-8000-000000000000', 'Valutazione rischio legionella e campionamenti', 'Valutazione rischio legionella e campionamenti', null, null, null],
  ['7ed48ab6-d4e0-4fd9-bfdd-7777e92918b8', 'Manutenzione cancelli e portoni motorizzati', 'Manutenzione cancelli e portoni motorizzati', null, null, null],
  ['b5a0b565-0000-4000-8000-000000000000', 'Manutenzione impianto sollevamento acque reflue', 'Manutenzione impianto sollevamento acque reflue', null, null, null],
  ['9d6ed668-0000-4000-8000-000000000000', 'Pulizia canne fumarie collettive', 'Pulizia canne fumarie collettive', null, null, null],
]

export async function alignCatalog(db) {
  await db.exec('BEGIN')
  for (const [id, was, title, months, mode, type] of VOCI) {
    const r = await db.query(
      `update public.maintenance_templates set id=$1::uuid, title=$3, frequency_months=coalesce($4::int, frequency_months),
         completion_mode=coalesce($5::text::completion_mode, completion_mode), obligation_type=coalesce($6::text::obligation_type, obligation_type),
         priority=case coalesce($5::text, completion_mode::text) when 'promemoria' then 'N1' when 'residente' then 'N2' else 'N3' end::public.maintenance_priority
       where title=$2`, [id, was, title, months, mode, type])
    if (r.affectedRows !== 1) console.warn(`  catalogo: "${was}" trovata ${r.affectedRows} volte`)
  }
  await db.query('update public.maintenance_templates set is_active = false where not (id = any($1::uuid[]))', [VOCI.map(v => v[0])])
  await db.exec('COMMIT')
}

/** Differenze note fra le migrazioni e il database vero (vedi B50 nel backlog). */
export async function alignSchema(db) {
  // Una residenza ha un solo amministratore: il vincolo esiste solo sul database vero.
  await db.exec(`ALTER TABLE public.admin_assignments DROP CONSTRAINT IF EXISTS admin_assignments_profile_id_residence_id_key;
    ALTER TABLE public.admin_assignments ADD CONSTRAINT admin_assignments_residence_id_key UNIQUE (residence_id);`)
}
