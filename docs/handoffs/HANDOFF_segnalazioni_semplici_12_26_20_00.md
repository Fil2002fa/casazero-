# Handoff 26/12/2026: segnalazioni e scheda casa più semplici

Ramo `claude/lab`. `main` e il database vero non toccati. Nessuna migrazione nuova: usa gli atti della 061 e 063, ancora NON applicate.

## Cosa cambia
- Segnalazione nuova: solo "Prendi in carico" e "Chiama". "Non accogliere" non è più tra le prime scelte.
- Dopo la presa in carico la strada principale è la telefonata: "Segna la visita". In alternativa "Fagli scegliere l'orario" o "Lo chiama la ditta" (usa il promemoria interno).
- "Cambia gli orari" si apre con quelli già proposti.
- "Chi va sul posto" al posto di "Chi interviene", con i fornitori della residenza da toccare.
- Visita confermata e nome indicato: messaggio pronto, WhatsApp, copia, chiama. CasaZero non invia e non sa se è partito.
- Tolto "Prometti un aggiornamento". Le promesse già fatte restano visibili e si chiudono scrivendo al residente.
- "Chiudi senza visita": "Risolto a distanza" (chiede conferma al residente) o "Non serve intervenire" (stato `respinta`, etichetta "Chiusa senza intervento").
- Scheda unità: impianti in righe apribili, consegna modificabile lì, nuova segnalazione già compilata, riga sugli impianti di cui non risulta niente.

## Non fatto
- Foto nelle risposte del residente. "L'ho mandato" per il messaggio alla ditta (serve un dato nuovo).
- Stati "c'è / predisposto / non c'è" e divisione Serramenti e Finiture (servono modifiche al database).

## Verifica
`npm run lab:prove`: 100 prove. Tre nuove: avviso alla ditta, orari già compilati, consegna dalla scheda.
