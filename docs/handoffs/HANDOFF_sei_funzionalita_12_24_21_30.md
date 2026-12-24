# Handoff: sei funzionalità in prova · 24/12/2026 21:30

## Sommario
Sul ramo `claude/lab` ci sono sei funzionalità prese da prodotti concorrenti, provate in locale con dati inventati.
`main` e il database vero non sono stati toccati. Le migrazioni 061 e 062 NON sono applicate.

## Lavoro completato
- [x] Segnala un problema (residente): `/segnalazioni`
- [x] Post-vendita (impresa): `/admin/segnalazioni`
- [x] Parti comuni e pratiche (amministratore): `/admin/segnalazioni`, `/admin/segnalazioni/pratiche/[groupId]`
- [x] Scheda dell'unità (impresa) e La mia casa (residente): `/admin/residences/[id]/units/[unitId]`, `/casa`
- [x] Rapporto del tecnico letto dall'AI (amministratore): modulo di completamento, `/api/read-report`
- [x] Cerca nella tua casa (residente): `/cerca`, `/api/cerca`

## File toccati
### Creati (principali)
- `supabase/migrations/061_tickets.sql`: segnalazioni, pratiche, storico append-only, foto
- `supabase/migrations/062_document_texts.sql`: testo dei PDF e contatore delle risposte AI, solo service_role
- `src/lib/tickets.ts`, `tickets.server.ts`: regole pure, lettura e avvisi
- `src/lib/unit-sheet.ts`, `report-reading.ts`, `ai-quote.ts`, `house-search.ts`, `house-sources.server.ts`, `pdf-text.server.ts`
- `src/lib/use-safe-transition.ts`: evita il pulsante fermo su "Invio…"
### Modificati (principali)
- Home residente, barra residente, sidebar, tabella unità, `N3AdminActions.tsx`, `completeN3` (avvisa se il verbale non si allega)
- `next.config.ts`: `serverExternalPackages: ['pdfjs-dist']`
- `scripts/verify-pdf-text.mjs`: ammessi due lettori PDF nominati (browser e server), prima uno
- `vercel.json`: nessuna anteprima automatica per `claude/lab`, perché userebbe il database vero

## Decisioni chiave
- **Ricerca prima, AI dopo**: la pagina giusta si trova senza AI. La risposta AI parte solo su richiesta.
- **Citazione verificata dal codice**: frase o numero assente nel documento significa risposta scartata.
- **Domanda mai salvata** e mai nei log. Massimo 30 risposte AI al giorno per persona.
- **Documenti caricati dal residente** fuori da ricerca, AI e scheda dell'impresa.
- **Prima della conferma** il rapporto del tecnico non scrive niente in `completions`.

## Stato attuale
### Funziona (provato in locale, anche sulla build di produzione)
- Percorsi completi dei tre ruoli, isolamento tra unità, imprese e amministratori
- AI con servizio giù, risposta rotta, frase inventata, numero inventato, tetto giornaliero
- Con le tabelle nuove assenti le pagine vecchie funzionano e quelle nuove dicono "non disponibile"
- `tsc` e `lint` puliti, `next build` riuscita (font Google simulati), tutti i `verify:*` tranne `verify:features`

### Non funziona / da verificare
- `verify:features` non eseguito: servono le credenziali del database
- Qualità delle risposte AI vere: manca una chiave API, provata solo con risposte finte
- Supabase vero (Auth, Storage, URL firmati), Vercel, email reali, telefono reale
- I moduli già presenti prima di questo lavoro usano ancora `useTransition` semplice: possono avere lo stesso blocco. Non misurato

## Prossimi passi
1. Filippo decide sul database di prova separato, poi si applicano lì tutte le migrazioni e i dati inventati
2. Chiave API di prova e tre rapporti veri senza dati personali
3. Filippo prova le sei funzionalità e per ognuna dice tengo, cambio, butto
4. Solo per quelle tenute: si scritto su 061 (aggiunge policy SELECT) e PR verso `main`

## Domande aperte
- Le parti comuni le segue l'amministratore dal primo giorno o dopo la consegna del condominio?
- Per quanto tempo si tengono foto e segnalazioni chiuse?

## Leggi emerse (candidate per CLAUDE.md)
- **Regole di codice**: "Nei moduli client che aspettano una server action o una navigazione usare `useSafeTransition` (`src/lib/use-safe-transition.ts`), non `useTransition`. In produzione il risultato può arrivare senza che React ridisegni: misurati 22 blocchi su 160 azioni prima, 0 su 160 dopo. In sviluppo non si vede."
- **Invarianti**: "Un testo prodotto dall'AI si mostra solo con la frase della fonte, e la frase va ritrovata nel documento dal codice (`src/lib/ai-quote.ts`), mai dall'AI."
