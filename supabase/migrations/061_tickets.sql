-- ============================================================
-- 061 — Segnalazioni del residente (tickets)
-- ------------------------------------------------------------
-- STATO: NON APPLICATA al database vero. Scritta e provata solo in locale
-- (ramo claude/lab). Aggiunge policy SELECT nuove: serve il si' scritto di
-- Filippo prima di applicarla (CLAUDE.md, Migrazioni e database).
--
-- COSA FA
--  tickets        una riga per segnalazione, con lo stato corrente
--  ticket_events  storico append-only: un trigger rifiuta UPDATE e DELETE
--  ticket_photos  foto della segnalazione, bucket privato ticket-photos
--  ticket_groups  pratica unica che raccoglie piu' segnalazioni dello stesso
--                 problema nelle parti comuni; il residente non la vede
--
-- CHI LEGGE (RLS)
--  residente   le segnalazioni della sua unita', se chi le ha aperte ne e'
--              ancora membro attivo (stessa regola di resident_documents, 059:
--              dopo una vendita il nuovo proprietario non vede foto altrui)
--  super_admin quelle delle residenze del proprio builder
--  admin       solo quelle sulle PARTI COMUNI delle residenze che segue, mai
--              quelle dentro gli appartamenti
--
-- CHI SCRIVE: nessun utente direttamente. Le scritture passano dalle due
-- funzioni qui sotto, eseguibili solo dal service role, chiamate dalle server
-- action dopo il controllo dei permessi. Stato ed evento nascono nella stessa
-- transazione: non puo' esistere un cambio di stato senza traccia.
--
-- completions NON e' toccata.
-- ============================================================

CREATE TABLE public.ticket_groups (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id uuid NOT NULL REFERENCES public.residences(id),
  title        text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 80),
  created_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_groups_residence_idx ON public.ticket_groups (residence_id);

CREATE TABLE public.tickets (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id     uuid NOT NULL REFERENCES public.residences(id),
  -- nullo solo per un problema delle parti comuni nato da un rapporto tecnico
  unit_id          uuid REFERENCES public.units(id),
  number           integer NOT NULL CHECK (number > 0),
  created_by       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  -- senza residente nessuno puo' confermare: la segnalazione risolta e' chiusa
  has_resident     boolean GENERATED ALWAYS AS (created_by IS NOT NULL) STORED,
  scope            text NOT NULL CHECK (scope IN ('appartamento', 'parti_comuni')),
  place            text NOT NULL CHECK (char_length(place) BETWEEN 1 AND 200),
  description      text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 1000),
  status           text NOT NULL DEFAULT 'nuova'
                   CHECK (status IN ('nuova', 'in_lavorazione', 'risolta', 'respinta')),
  -- chi la segue: le parti comuni possono passare tra impresa e amministratore
  handler          text NOT NULL DEFAULT 'impresa' CHECK (handler IN ('impresa', 'amministratore')),
  -- 'telefono' = registrata dall'impresa o dall'amministratore per il residente;
  -- 'rapporto' = osservazione letta in un rapporto tecnico e confermata da una persona
  source           text NOT NULL DEFAULT 'portale' CHECK (source IN ('portale', 'telefono', 'rapporto')),
  group_id         uuid REFERENCES public.ticket_groups(id),
  -- chi interviene, testo libero: i fornitori sono un dato interno dell'impresa
  assignee_name    text CHECK (char_length(assignee_name) BETWEEN 1 AND 80),
  -- prossima azione con data: il residente la legge
  next_action      text CHECK (char_length(next_action) BETWEEN 1 AND 120),
  next_action_date date,
  -- impianto indicato dall'impresa: chiave della tassonomia SISTEMI
  sistema          text,
  -- data e ora di calendario, senza fuso: e' l'ora scritta dall'impresa
  appointment_date date,
  appointment_time text CHECK (appointment_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  reply            text CHECK (char_length(reply) <= 1000),
  -- risposta del residente a "E' tutto a posto?"; null = non ha risposto
  confirmed_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (residence_id, number),
  CHECK (unit_id IS NOT NULL OR (scope = 'parti_comuni' AND source = 'rapporto')),
  CHECK (handler = 'impresa' OR scope = 'parti_comuni'),
  CHECK (group_id IS NULL OR scope = 'parti_comuni'),
  CHECK ((next_action IS NULL) = (next_action_date IS NULL)),
  CHECK (status <> 'respinta' OR reply IS NOT NULL),
  CHECK (confirmed_at IS NULL OR status = 'risolta')
);
CREATE INDEX tickets_unit_idx ON public.tickets (unit_id, created_at DESC);
CREATE INDEX tickets_group_idx ON public.tickets (group_id) WHERE group_id IS NOT NULL;
CREATE INDEX tickets_residence_idx ON public.tickets (residence_id, status, created_at);

CREATE TABLE public.ticket_events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id  uuid NOT NULL REFERENCES public.tickets(id),
  event_type text NOT NULL CHECK (event_type IN (
    'creata', 'presa_in_carico', 'appuntamento_fissato', 'risolta',
    'respinta', 'confermata', 'riaperta', 'impianto_indicato',
    'incaricato', 'prossima_azione', 'passata', 'collegata', 'scollegata'
  )),
  -- congelati all'atto, senza FK: lo storico sopravvive all'account
  actor_id   uuid,
  actor_role public.user_role,
  actor_name text,
  payload    jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_events_ticket_idx ON public.ticket_events (ticket_id, created_at);

CREATE TABLE public.ticket_photos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id    uuid NOT NULL REFERENCES public.tickets(id),
  storage_path text NOT NULL UNIQUE,
  position     smallint NOT NULL CHECK (position BETWEEN 1 AND 5),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, position)
);

CREATE OR REPLACE FUNCTION public.czero_ticket_events_immutabile()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'ticket_events: lo storico non si modifica';
END;
$$;
CREATE TRIGGER ticket_events_immutabile
  BEFORE UPDATE OR DELETE ON public.ticket_events
  FOR EACH ROW EXECUTE FUNCTION public.czero_ticket_events_immutabile();

-- ---------- lettura ----------
ALTER TABLE public.ticket_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_photos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ticket_groups, public.tickets, public.ticket_events, public.ticket_photos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ticket_groups, public.tickets, public.ticket_events, public.ticket_photos TO authenticated;

CREATE POLICY "tickets: il residente legge quelle della sua unita"
  ON public.tickets FOR SELECT TO authenticated
  USING (created_by IS NOT NULL AND public.czero_resident_doc_visible(unit_id, created_by));

CREATE POLICY "tickets: super_admin legge quelle delle sue residenze"
  ON public.tickets FOR SELECT TO authenticated
  USING (
    public.czero_user_role() = 'super_admin'::public.user_role
    AND EXISTS (
      SELECT 1 FROM public.residences r
       WHERE r.id = tickets.residence_id
         AND r.builder_id = public.czero_user_builder_id()
    )
  );

CREATE POLICY "tickets: admin legge le parti comuni che segue"
  ON public.tickets FOR SELECT TO authenticated
  USING (
    tickets.scope = 'parti_comuni'
    AND public.czero_user_role() = 'admin'::public.user_role
    AND EXISTS (
      SELECT 1 FROM public.admin_assignments aa
       WHERE aa.profile_id = (SELECT auth.uid()) AND aa.residence_id = tickets.residence_id
    )
  );

-- Il titolo della pratica e' un dato di lavoro: mai al residente.
CREATE POLICY "ticket_groups: impresa e amministratore della residenza"
  ON public.ticket_groups FOR SELECT TO authenticated
  USING (
    public.czero_user_role() IN ('super_admin'::public.user_role, 'admin'::public.user_role)
    AND public.czero_can_access_residence(residence_id)
  );

-- Chi vede la segnalazione vede i suoi eventi e le sue foto: la subquery
-- applica le policy di tickets.
CREATE POLICY "ticket_events: legge chi vede la segnalazione"
  ON public.ticket_events FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_events.ticket_id));

CREATE POLICY "ticket_photos: legge chi vede la segnalazione"
  ON public.ticket_photos FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_photos.ticket_id));

-- ---------- scrittura (solo service role) ----------
CREATE OR REPLACE FUNCTION public.czero_ticket_create(
  p_residence_id uuid, p_unit_id uuid, p_created_by uuid, p_actor_id uuid, p_actor_role public.user_role, p_actor_name text,
  p_source text, p_scope text, p_place text, p_description text, p_photos text[]
) RETURNS TABLE (ticket_id uuid, ticket_number integer, ticket_handler text, ticket_residence_id uuid)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_residence uuid;
  v_id uuid;
  v_number integer;
  v_handler text := 'impresa';
BEGIN
  -- la residenza viene dall'unita'; senza unita' la passa chi chiama
  IF p_unit_id IS NULL THEN
    v_residence := p_residence_id;
  ELSE
    SELECT u.residence_id INTO v_residence FROM public.units u WHERE u.id = p_unit_id;
  END IF;
  IF v_residence IS NULL THEN RAISE EXCEPTION 'residenza non trovata'; END IF;

  -- parti comuni: le segue l'amministratore, se la residenza ne ha uno
  IF p_scope = 'parti_comuni' AND EXISTS (
    SELECT 1 FROM public.admin_assignments aa WHERE aa.residence_id = v_residence
  ) THEN v_handler := 'amministratore'; END IF;

  -- numerazione per residenza, senza doppioni
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_residence::text, 61));
  SELECT COALESCE(max(t.number), 0) + 1 INTO v_number FROM public.tickets t WHERE t.residence_id = v_residence;

  INSERT INTO public.tickets (residence_id, unit_id, number, created_by, source, handler, scope, place, description)
  VALUES (v_residence, p_unit_id, v_number, p_created_by, p_source, v_handler, p_scope, p_place, p_description)
  RETURNING id INTO v_id;

  INSERT INTO public.ticket_photos (ticket_id, storage_path, position)
  SELECT v_id, x.path, x.ord::smallint
    FROM pg_catalog.unnest(COALESCE(p_photos, '{}'::text[])) WITH ORDINALITY AS x(path, ord);

  INSERT INTO public.ticket_events (ticket_id, event_type, actor_id, actor_role, actor_name, payload)
  VALUES (v_id, 'creata', p_actor_id, p_actor_role, p_actor_name, pg_catalog.jsonb_build_object(
    'foto', COALESCE(pg_catalog.array_length(p_photos, 1), 0), 'origine', p_source));

  RETURN QUERY SELECT v_id, v_number, v_handler, v_residence;
END;
$$;

-- Un atto = stato + evento, nella stessa transazione. p_from protegge da due
-- schede aperte: se lo stato e' cambiato torna false e non scrive niente.
-- p_data porta solo le chiavi dell'atto: testo, data, ora, sistema, incaricato,
-- azione, handler, group_id.
CREATE OR REPLACE FUNCTION public.czero_ticket_act(
  p_ticket_id uuid, p_event text, p_from text, p_to text,
  p_actor_id uuid, p_actor_role public.user_role, p_actor_name text, p_data jsonb
) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  -- chiudere, respingere o riaprire azzera l'azione prevista
  v_reset boolean := p_event IN ('risolta', 'respinta', 'riaperta');
BEGIN
  UPDATE public.tickets t SET
    status           = p_to,
    reply            = CASE WHEN p_event IN ('risolta', 'respinta') THEN p_data->>'testo'
                            WHEN p_event = 'riaperta' THEN NULL ELSE t.reply END,
    appointment_date = CASE WHEN p_event = 'appuntamento_fissato' THEN (p_data->>'data')::date
                            WHEN p_event = 'riaperta' THEN NULL ELSE t.appointment_date END,
    appointment_time = CASE WHEN p_event = 'appuntamento_fissato' THEN p_data->>'ora'
                            WHEN p_event = 'riaperta' THEN NULL ELSE t.appointment_time END,
    next_action      = CASE WHEN p_event = 'prossima_azione' THEN p_data->>'azione'
                            WHEN v_reset THEN NULL ELSE t.next_action END,
    next_action_date = CASE WHEN p_event = 'prossima_azione' THEN (p_data->>'data')::date
                            WHEN v_reset THEN NULL ELSE t.next_action_date END,
    assignee_name    = CASE WHEN p_event = 'incaricato' THEN p_data->>'incaricato' ELSE t.assignee_name END,
    sistema          = CASE WHEN p_event = 'impianto_indicato' THEN p_data->>'sistema' ELSE t.sistema END,
    handler          = CASE WHEN p_event = 'passata' THEN p_data->>'handler' ELSE t.handler END,
    group_id         = CASE WHEN p_event = 'collegata' THEN (p_data->>'group_id')::uuid
                            WHEN p_event = 'scollegata' THEN NULL ELSE t.group_id END,
    confirmed_at     = CASE WHEN p_event = 'confermata' THEN pg_catalog.now() ELSE t.confirmed_at END,
    updated_at       = pg_catalog.now()
  WHERE t.id = p_ticket_id AND t.status = p_from
    AND (p_event NOT IN ('confermata', 'riaperta') OR t.confirmed_at IS NULL)
    -- una pratica raccoglie solo segnalazioni della sua residenza
    AND (p_event <> 'collegata' OR EXISTS (
      SELECT 1 FROM public.ticket_groups g
       WHERE g.id = (p_data->>'group_id')::uuid AND g.residence_id = t.residence_id));
  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO public.ticket_events (ticket_id, event_type, actor_id, actor_role, actor_name, payload)
  VALUES (p_ticket_id, p_event, p_actor_id, p_actor_role, p_actor_name,
          pg_catalog.jsonb_strip_nulls(COALESCE(p_data, '{}'::jsonb)));
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.czero_ticket_create(uuid, uuid, uuid, uuid, public.user_role, text, text, text, text, text, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.czero_ticket_act(uuid, text, text, text, uuid, public.user_role, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.czero_ticket_create(uuid, uuid, uuid, uuid, public.user_role, text, text, text, text, text, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.czero_ticket_act(uuid, text, text, text, uuid, public.user_role, text, jsonb) TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.tickets TO service_role;
GRANT SELECT, INSERT ON public.ticket_groups, public.ticket_events, public.ticket_photos TO service_role;

-- ---------- foto ----------
-- Nessuna policy su storage.objects: si carica e si legge solo con indirizzi
-- firmati a tempo, creati dal server dopo aver verificato i permessi.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('ticket-photos', 'ticket-photos', false, 3145728, ARRAY['image/jpeg'])
ON CONFLICT (id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
