# Handoff: prova completa sul PC · notte 24-25/12/2026

## Sommario
L'app intera, con le sei funzionalità, si prova sul PC con un doppio clic: niente Supabase, niente costi, dati inventati.
Il progetto Supabase di prova NON è stato creato: costa circa 10 dollari al mese e va deciso da Filippo.
`main` e il database vero non sono stati toccati. Migrazioni 060, 061 e 062 NON applicate.

## Come si avvia
```powershell
git clone -b claude/lab https://github.com/Fil2002fa/casazero-.git casazero-prova
```
Poi doppio clic su `prova.cmd` nella cartella `casazero-prova`. Si apre il browser su http://localhost:54399.
- Riparti da zero: `npm run lab:nuovo`
- AI vera: file `.env.local` nella cartella con `ANTHROPIC_API_KEY=...`, poi riavvia
- Aggiornare: `git pull` e di nuovo doppio clic

## Lavoro completato
- [x] `scripts/lab/`: Postgres incorporato (PGlite) con tutte le migrazioni e le RLS vere, finto Auth/Storage/REST solo su questo computer, dati inventati, scelta della persona, "persona nuova" per provare gli inviti
- [x] `prova.cmd`: installa, prepara e apre il browser
- [x] `RenderNudge` in `src/app/layout.tsx`: una sola protezione contro il pulsante fermo su "Invio…"
- [x] Numero di segnalazioni da seguire accanto a Post-vendita e Parti comuni
- [x] Contrasto dei testi secondari del residente e di `status-inprogress` (#A34B08), link telefono più alti
- [x] Documenti dell'impresa sul telefono: le schede non sbordano più
- [x] Senza chiave AI il pulsante "Leggi e compila" non compare
- [x] Messaggio di invio fallito più onesto quando la sessione è scaduta

## Decisioni chiave
- **Copia separata sul PC** invece del progetto Supabase a pagamento: gratis e non può toccare i dati veri. `start.mjs` sostituisce indirizzi e chiavi prima di avviare Next, `distDir` separata (`.next-lab`)
- **Protezione unica** invece di cambiare ogni modulo: il blocco riguarda anche `router.refresh()` usato in decine di punti

## Stato attuale
### Funziona (provato su Linux, versione compilata, clone pulito)
- I percorsi delle sei funzionalità, invito di una persona nuova, nuova residenza, documenti, foto, completamento con allegato, PDF del fascicolo
- Blocco su "Invio…": 22 su 160 prima, 0 su 95 con la protezione unica
- Doppio clic, due schede insieme, rete assente, sessione scaduta
- Accessibilità (axe, WCAG A e AA) senza errori sulle pagine nuove, a 320, 360 e 1440 px
- Isolamento: pagine e chiamate dirette ai dati per 7 account
- `tsc`, `lint`, tutti i `verify:*` tranne `verify:features` (servono le credenziali del database)

### Non provato
- Windows: scritto per Windows ma provato solo su Linux
- Qualità dell'AI con risposte vere
- Supabase vero, Vercel, email vere, telefono vero

### Da sapere
- Il finto Supabase imita solo ciò che l'app usa. Una funzione nuova può richiedere di ampliarlo
- L'accesso con email e link non è imitato: si entra con "Continua con Google", che apre la scelta della persona
- L'amministratore vede anche i documenti delle singole unità della sua residenza: regola già presente, non cambiata

## Prossimi passi
1. Filippo prova e per ogni funzionalità dice tengo, cambio, butto
2. Chiave AI e tre rapporti veri senza dati personali
3. Per quelle tenute: sì scritto sulla 061 e PR verso `main`

## Leggi emerse (candidate per CLAUDE.md)
- **Regole di codice**: "`RenderNudge` nel layout radice non si toglie senza rimisurare in build di produzione: senza, circa un'azione su dieci resta ferma su 'Invio…' anche se il dato è salvato. In sviluppo non si vede."
- **Comandi**: "`npm run lab` apre l'app intera in locale con dati inventati e RLS vere. Le prove di funzioni nuove si fanno lì prima di toccare Supabase."
