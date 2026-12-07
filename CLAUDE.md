CasaZero è il libretto di manutenzione digitale dell'immobile che un costruttore consegna
al momento della vendita. Multi-tenant. Cliente pilota: Furlan Costruzioni.
Residenza demo: **Residenza Cavaccio (15 unità)** — demo throwaway, verrà eliminata.

> Questo file contiene le **leggi** del progetto. Lo **stato** corrente è nell'ultimo
> handoff in `docs/handoffs/` — **leggilo sempre a inizio sessione.**
> Spec estesa (parzialmente superata, vedi nota in cima): `docs/spec.md`.
> Catalogo manutenzioni corrente: `docs/catalogo-manutenzioni-v2.md` (19 voci).

## Stack

- Next.js 15 App Router + TypeScript, Tailwind v4, Vercel
- Supabase: Postgres + RLS, Auth, Storage — project ref `kuvekkseclhhcamojysj`
- `@react-pdf/renderer` per i PDF (route API con `runtime = 'nodejs'`), Resend per email
- Dual shell: `(dashboard)` per super_admin/admin desktop · `(app)` per residente PWA
- Ambiente di sviluppo: Windows / PowerShell. **Il cron NON gira in locale**: item con
  `next_due_date` passata che appaiono "Pianificata" in dev è comportamento corretto.

## Nomenclatura ufficiale (modello a due assi — v2)

**La sigla N1/N2/N3 è ABOLITA.** Non usarla mai in codice nuovo, UI, commenti o documenti.

- **Modalità** (`completion_mode`) — chi completa: `residente` · `amministratore` · `promemoria`
- **Tipo** (`obligation_type`) — vincolo: `Obbligo di legge` · `Raccomandata` · `Consiglio`

**Dual-write attivo (debito tecnico intenzionale):** ogni scrittura da form super_admin
aggiorna i due assi E la colonna legacy `priority` (promemoria→N1, residente→N2,
amministratore→N3), perché le viste residente e admin leggono ancora `priority`.
Non rimuovere `priority` né il dual-write finché quelle viste non migrano.

## Invarianti (mai violare)

- **`completions` è il fascicolo legale: immutabile.** Nessun agente o migrazione la tocca.
  RLS: INSERT solo ruolo `admin`; il super_admin non deve MAI poter scrivere nel fascicolo.
- **Promemoria non è mai "scaduta".** Le card promemoria non leggono `status` né confrontano
  date, qualunque cosa dica il DB: rendering sempre "Consigliata · ogni X mesi", blu.
  Vietato il linguaggio scadenza/scaduta su queste voci. Garanzia strutturale, non cosmetica.
- **Piano ≠ fascicolo.** Item archiviati (`activation_status`) spariscono dal piano attivo
  ma i loro completamenti restano visibili nello storico/fascicolo.
- **L'immutabilità del fascicolo si estende agli allegati che ne sono prova:** il bucket
  storage `attachments` non ha policy DELETE per nessun ruolo, nemmeno l'uploader. Un
  eventuale cleanup va fatto solo via service role, mai riaprendo una policy DELETE
  per utenti autenticati.
- **Email utenti da `auth.users`** via service role client (`auth.admin.getUserById`),
  mai da `profiles` (che non ha colonna email — non aggiungerla: due fonti di verità).
- **`admin_assignments` è stato corrente, non storico.** Cambio admin = DELETE + INSERT.
  Lo storico legale è solo `completions`.

## Metodo di lavoro (non negoziabile)

1. **Apertura sessione:** `git log --oneline -10` + `git status --short` come primo
   comando. Se handoff e git divergono, vince git.
2. **FASE 0 — diagnosi read-only con STOP.** Prima di qualsiasi modifica: investigare,
   riportare i risultati e FERMARSI in attesa di approvazione esplicita.
3. **Prove, non descrizioni.** Ogni affermazione sul comportamento attuale va provata con
   le righe di codice reali (path + numero riga) o con l'output di query eseguite.
4. **Discrepanze di conteggio/dati:** confrontare PRIMA lo scope delle query
   (builder-wide vs singola residenza, filtrata vs no) e solo dopo le definizioni.
   Eseguire le query esatte di ogni superficie e mostrare i risultati affiancati.
5. **Un concern per commit.** Task multipli = commit sequenziali separati. Segnalare
   esplicitamente ogni scope creep invece di assorbirlo.
6. **Gate unico prima di ogni commit:** `npm run verify` con output completo incollato.
   Mai dichiarare build pulita senza mostrarla. Diff mostrato prima di committare.
7. **Messaggi di commit:** MAI here-string PowerShell con virgolette doppie. Usare riga
   singola senza caratteri speciali, oppure `git commit -F <file>` con messaggio su file.
8. **Fine sessione:** generare l'handoff con `/handoff`. Non modificare mai questo file
   (CLAUDE.md) direttamente: proporre i cambiamenti nella sezione "Leggi emerse" dell'handoff.

## Migrazioni e database

- Claude Code può applicare migrazioni direttamente sul progetto Supabase CasaZero tramite il server MCP Supabase.
- Prima di ogni migrazione mostra il SQL e cosa cambia.
- SQL sempre incollato per intero nella risposta, oltre che su file.
- Applica senza chiedere solo le migrazioni additive: nuove tabelle, nuove colonne, nuovi indici.
- Operazioni distruttive (DROP, DELETE di massa, rinomina di colonne con dati, ALTER TYPE su dati esistenti): fermati e chiedi conferma esplicita a Filippo.
- Modifiche RLS che allargano l'accesso (nuove policy, policy più permissive): fermati e chiedi conferma esplicita a Filippo.
- Manutenzione non distruttiva (per esempio ANALYZE) è permessa senza conferma.
- Dopo ogni migrazione esegui le verifiche e riporta PASS o FAIL.
- Se un probe di verifica pianificato non è eseguibile per un limite d'ambiente (permessi del SQL Editor, protezioni di sistema), il footer di verifica riporta il motivo esatto e cosa lo ha sostituito — mai un esito positivo non verificato.
- Ogni migrazione aggiunge una riga a `docs/migrations.log` (creato alla prima migrazione) (data, file, esito).
- Le verifiche di sola lettura usano solo SELECT.
- `completions` resta immutabile e off-limits.

## Regole di codice ricorrenti (bug class note)

- **Helper condivisi obbligatori** quando lo stesso valore appare in più superfici
  (contatore + lista, schermo + PDF): una sola funzione fonte di verità
  (es. `unitHasNoActiveAccount`, `formatUnitLabel`). Mai ricalcolare inline.
- **Pluralizzazione italiana via helper** ("1 mese", non "1 mesi").
- **Mai elementi interattivi annidati** (button dentro button/link) → hydration error.
- **Gap di configurazione:** se esiste un elemento dedicato (es. card admin), il gap si
  mostra lì; le tile ambra della zona attenzione sono solo per gap senza elemento dedicato.
- **Nelle policy RLS su `storage.objects`** con subquery su un'altra tabella, qualificare
  sempre i riferimenti alle colonne di `storage.objects` (`objects.name`, `objects.owner_id`...),
  anche quando la tabella nella subquery non ha una colonna omonima: un riferimento non
  qualificato si lega silenziosamente alla tabella sbagliata, senza errore di parsing —
  il ramo della policy risulta sempre-falso o sempre-vero e si scopre solo a runtime.
- **Mai scartare `error` da una destrutturazione Supabase, mai collassare un
  fallimento tecnico in un messaggio di dominio.** `const { data } = await
  supabase...` senza `error` trasforma qualunque causa (permessi, rete, query
  malformata, credenziali d'ambiente) nello stesso esito UI generico — chi
  guarda lo schermo non può distinguere "non hai i permessi" da "il server ha
  un problema". Trovata tre volte nella stessa sessione: banner "Permessi
  insufficienti" su query `profiles` in `units/actions.ts`, e due varianti su
  `welcome/[token]/page.tsx` (select `invites`). Destrutturare sempre `error`,
  loggarlo lato server, e distinguere nel messaggio utente l'esito di dominio
  (vero "non trovato"/"non autorizzato") dal fallimento tecnico ("riprova").

## Comandi

```bash
npm run dev          # server di sviluppo (finestra PowerShell separata)
npm run build        # build di produzione
npm run verify       # gate pre-commit: tsc + lint + stato git
```

## Account di test

`pippoloro02` (super_admin) · `filippoloro02` (admin) · `lorofilippo2002` (residente)
Alias demo admin: `pippoloro02+adminB/C@gmail.com`

## Wiki Knowledge Base

Path: `C:\progetti\CasaZeroVault\wiki`

Quando serve contesto non già presente in questo progetto:
1. Leggi prima `wiki/hot.md` (cache del contesto recente)
2. Se non basta, leggi `wiki/index.md`
3. Se servono dettagli di dominio, leggi il sub-index del dominio pertinente
4. Solo allora entra nelle pagine specifiche della wiki

Non leggere la wiki per domande generiche di coding o task estranei a CasaZero.

## Gestione sessione e cache

- Scegli modello ed effort a inizio sessione e non cambiarli a metà task.
- Quando devo interrompere il lavoro: prima scrivi un handoff breve (stato, file toccati, prossimo passo) in `docs/handoffs/`, oppure ti chiedo `/compact` a un punto di pausa naturale.
- Se riprendo dopo più di 1 ora (5 minuti se uso una chiave API): proponi di aprire una sessione nuova partendo dall'ultimo handoff invece di continuare quella vecchia.
- Tra task non collegati proponi `/clear`.
- Non rileggere file interi se già letti in questa sessione.
