# Handoff: appuntamenti e barra in basso · 26/12/2026

## Sommario
Dalla prova di Filippo e dalla ricerca UX del 26/12. Solo ramo `claude/lab`: `main` e il database vero non toccati.
Migrazioni 060, 061, 062 e 063 NON applicate. La 063 dipende dalla 061 e, sul vero, serve il sì scritto di Filippo: policy nuova su `ticket_reminders`, policy più stretta su `ticket_events`.

## Fatto
- [x] Barra in basso del residente: un solo componente, nomi sempre visibili, voce attiva anche nei dettagli. Provata a 320px
- [x] Promemoria interno: uno per segnalazione, si modifica, si completa, si elimina. Lo legge solo chi segue la segnalazione, anche dai dati diretti
- [x] Aggiornamento promesso al residente: separato dal promemoria e dall'appuntamento
- [x] Appuntamento: una o due fasce proposte, con scadenza. Il residente sceglie, chiede un altro orario o di essere richiamato. Se già concordato a voce, si registra
- [x] La visita ha il suo riquadro: non sparisce più dietro una data più vicina
- [x] Non si chiude con una proposta aperta o una visita futura. Vale anche nella funzione del database
- [x] Dopo la visita: risolto, serve altro lavoro, visita saltata
- [x] Riapertura: "Ora tocca all'impresa" per il residente, gruppo "Da fare" per chi la segue, con l'intervento precedente. Spiegare è facoltativo
- [x] Storico del residente chiuso sotto "Vedi aggiornamenti"

## Scelte fatte senza chiedere
- "Senza prossima azione" è diventato "Da fare" e raccoglie tutto ciò che aspetta chi segue
- Nella pratica (più segnalazioni insieme) non si fissano appuntamenti: si fa uno per uno
- La scadenza letta da un rapporto tecnico diventa un promemoria interno

## Non fatto
- Foto nei dettagli aggiunti dopo l'invio: solo testo
- Promemoria automatico prima della visita e richiamo se il residente non conferma
- Avviso via email quando una proposta scade: si vede in "Da fare"

## Da validare con l'impresa
Il tecnico può tenere libera una fascia fino alla risposta? Se no, la scelta del residente non può confermare da sola.

## Verifica
`npx tsc --noEmit`, `next lint`, `npm run verify:tickets`, `npm run lab:prove`.
