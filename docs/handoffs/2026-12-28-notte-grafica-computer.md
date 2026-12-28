# Handoff 28 dicembre 2026, notte: grafica da computer e correzioni dei test

Ramo `claude/lab`, solo prova sul PC. `main` e database vero non toccati.
Migrazioni 060-064 scritte e NON applicate: serve il sì scritto di Filippo.
Copia della versione provata da Filippo la mattina: ramo `backup/lab-2026-12-28` (f9dbd4a).

## Fatto
- Un carattere per i titoli (Source Serif 4, prima in parte Georgia), Inter con i pesi veri, un solo verde.
- Menu verde scuro per residente e pannello. Home dalla versione di ChatGPT: cose da fare, foto, manutenzioni in linea.
- Manutenzioni e Documenti da computer: elenco e dettaglio affiancati. Il lavoro fatto si registra nella pagina.
- Fascicolo, Profilo, Cerca, guida: impaginati da computer. Finestre al centro.
- Modulo di segnalazione: bozza in `sessionStorage` (testo e luogo, non le foto), punto preciso fino a 160 caratteri,
  "Già segnalati" si legge senza uscire.
- Post-vendita: elenco a colonne con il promemoria a parte; "Da prendere in carico"; "Chi ci va" con nome e numero.
  Tolti WhatsApp, chiamata, "Cosa ti ha detto?" e la scelta dell'impianto.

## Migrazioni cambiate prima di applicarle
Nessuna 065: 061, 063 e 064 non sono mai state applicate, quindi sono corrette sul posto.
- 061: `tickets.place` fino a 200 caratteri (era 40); via `tickets.sistema`.
- 063 e 064: via l'evento `impianto_indicato`.
- 064: via `ticket_desk.assignee_reply`, `declined_name` e l'evento `ditta_risposta`.

## Decisioni prese da solo, da confermare
- Una risposta inviata non si modifica: resta scritta con data e ora, si corregge con un aggiornamento. Ora c'è scritto.
- Nel dettaglio manutenzione ci sono gli argomenti della guida, non le istruzioni passo passo del mockup:
  il codice vieta le procedure tecniche a chi abita (`verify-maintenance-guides.mjs`).
- Il logo resta la foglia, che è l'icona vera dell'app. Il "CZ" di ChatGPT non è adottato, e quello che c'era sul telefono è tolto.
- La foto della casa è un esempio nei dati di prova. Senza foto la Home usa tutta la larghezza.

## Verifiche
- `npm run lab:prove`: 110 su 110 (Linux, font locali perché Google Fonts non è raggiungibile da qui). Erano 105: cinque casi nuovi.
- `tsc --noEmit` pulito, `next lint` con soli avvisi che c'erano già.
- 46 `verify:*` ok. `verify:features` NON eseguito: chiede le credenziali del database vero.
- Le prove controllano anche che nessuna pagina esca di lato a 320, 390, 768, 1024, 1440 e 1920 pixel.
- NON provato: Windows, telefono vero, email vere, AI vera, Supabase vero.

## Da sapere
- In `manutenzioni/actions.ts` se l'allegato non si carica il lavoro viene registrato lo stesso e l'errore non si vede. C'era già, non toccato.
- "Segna come fatta" compare solo quando la manutenzione è scaduta. Era già così.
- `next build` scarica i font da Google: senza rete parte la versione lenta.

## Prossimo passo
Filippo guarda e finisce le prove il 29 pomeriggio. Guida nel Progetto: `claude/guida-test-2026-12-29.md`.

## Leggi emerse (proposte per CLAUDE.md)
- Un componente che usa `createPortal` va provato anche aperto al primo disegno: sul server `document` non esiste.
