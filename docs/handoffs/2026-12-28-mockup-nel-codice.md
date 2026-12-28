# Handoff 28 dicembre 2026: il mockup approvato è nel codice

Ramo `claude/lab`, solo prova sul PC. `main` e database vero non toccati.
Migrazioni 060, 061, 062, 063 e **064 scritte e NON applicate**: serve il sì scritto di Filippo.

## Fatto
- Residente da computer: menu a sinistra da 1024px, pagine larghe. Barra in basso solo sotto.
- Home: saluto, "La tua casa, oggi", tre scaffali (Manutenzioni, Documenti, Fascicolo), poi segnalazioni.
  "La mia casa" tolta. Contatti del costruttore in Profilo, "Cerca" in Documenti.
- Segnalazioni: testo prima, sei luoghi, foto; domanda e risposta con foto; aggiornamento con foto;
  fino a tre orari; il cambio di orario non annulla più la visita confermata.
- Scheda di Marco: Chi mandi (suggerimento dall'impianto), Quando si va, Ti manca un dettaglio, novità in alto.
- Lista Post-vendita: Da fare oggi e In corso, un elenco solo.
- Residenza, "Chi ha fatto cosa": ditte confermate e ditte lette dalle dichiarazioni, da confermare.
- Privacy: la ditta sta in `ticket_desk`, che il residente non legge nemmeno dai dati diretti.
  Telefono ed email del residente tolti da scheda segnalazione e scheda unità.

## Migrazione 064 in breve
`tickets`: question, question_by, question_at, resident_news, change_slot; via assignee_name (copiato prima).
Tabella `ticket_desk` con policy come `ticket_reminders`. `ticket_photos.event_id`. Sei eventi nuovi.
`czero_ticket_act` riscritta, stessa firma. Dipende da 061 e 063.
Prima di applicarla: contiene DROP COLUMN e policy nuove, quindi sì esplicito.

## Verifiche
- `npm run lab:prove`: 105 su 105 (Linux, font finti perché Google Fonts non è raggiungibile da qui).
- `tsc --noEmit` e `next lint` puliti. `verify:*` tutti ok tranne `verify:features`, che chiede le
  credenziali del database vero e qui non si può eseguire.
- NON provato: Windows, telefono vero, email vere, AI vera, Supabase vero.

## Da sapere
- Il commit delle segnalazioni tiene insieme residente e impresa: cambiano la stessa libreria
  (`tickets.ts`) e separati non compilano.
- L'avviso con il 112 è tolto dal modulo di segnalazione; resta in `/cerca`.
- Il suggerimento della ditta riconosce l'impianto da parole nel testo (`ticket-supplier.ts`): può sbagliare, sceglie sempre Marco.
- La ditta vale per tutta la residenza: il legame con la singola unità non c'è ancora.

## Prossimo passo
Filippo prova come Anna, Paolo e Marco. Poi correzioni. Dopo: ditta per unità, documenti raggruppati per impianto.

## Leggi emerse (proposte per CLAUDE.md)
- Ora in un modulo: mai `input type=time`, su alcuni computer mostra AM e PM. Usare `SlotFields`.
- Un dato interno dell'impresa non sta in una tabella che il residente legge: nasconderlo nella pagina non basta.
