# Handoff: prove per persona · 26/12/2026 00:30

## Sommario
`npm run lab:prove` prova l'app intera, 89 azioni divise per persona, con dati inventati. Passano tutte su Linux.
Su Windows vero gira a ogni push su `claude/lab` (`.github/workflows/prova-windows.yml`), compreso il doppio clic su `prova.cmd`.
`main` e il database vero non toccati. Migrazioni 060, 061 e 062 NON applicate.

## Difetti dell'app trovati e corretti (sul ramo)
- [x] Controllo notturno: se la lettura degli avvisi già inviati falliva, il sollecito ripartiva lo stesso, potenzialmente ogni notte. Ora la voce si salta e conta come errore
- [x] Fascicolo della residenza: un guasto mostrava "Nessun completamento registrato". Ora lo dice
- [x] Pagina non trovata: era in inglese e senza uscita
- [x] Documenti, Parti comuni: a schermo comparivano messaggi tecnici con gli id
- [x] Cerca nella tua casa: con i testi veri del catalogo il piano passava davanti al manuale
- [x] Etichette mancanti: rinomina unità, indietro e campi della nuova residenza

## Difetti della copia di prova trovati e corretti
- [x] Foto e documenti rifiutati su Windows (separatore dei percorsi)
- [x] Catalogo vecchio: le migrazioni da sole danno le 27 voci, non quelle correnti. `scripts/lab/catalogo.mjs` riporta id, titoli e frequenze da `docs/catalogo-manutenzioni-v2.md`. I titoli esatti del database vero possono differire
- [x] `UNIQUE(residence_id)` su `admin_assignments`: esiste solo sul database vero (B50)

## Trovato e NON corretto: serve una scelta
- Le note scritte nel completamento si vedono nel dettaglio della manutenzione e al residente, non nel fascicolo di impresa e amministratore
- La barra in basso del residente ha i nomi solo in Manutenzioni; nelle altre pagine solo le icone
- Righe cliccabili con pulsanti dentro (`Unità e inviti`, `Attività`): contrarie alla regola sugli elementi annidati
- `sollecitaItem` esiste ma nessun pulsante la usa
- Colori sotto contrasto: menu di Manutenzioni (`#93a19a`) e indirizzo in Amministratori

## Non coperto dalle prove
- AI con risposte vere, email vere, accesso con link via email, Google vero, telefono vero, Supabase vero
- Lettura AI dei documenti e creazione da documento: provato solo cosa succede quando l'AI non risponde

## Prossimi passi
1. Filippo prova e decide per ogni funzionalità: tengo, cambio, butto
2. Poi, per l'impresa: chiedere informazioni al residente, foto del lavoro finito, email quando c'è un ritardo

## Leggi emerse (candidate per CLAUDE.md)
- **Metodo**: "Prima di dichiarare finita una funzione nuova, aggiungere la sua prova a `scripts/lab/prove.mjs` e far passare `npm run lab:prove`."
- **Migrazioni**: "Una correzione fatta a mano sul database vero va scritta anche come migrazione: catalogo e vincolo su `admin_assignments` oggi non si ricostruiscono dal repo."
