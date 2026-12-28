-- ============================================================
-- 064 — Segnalazioni: domande, foto nelle risposte, ditta interna
-- ------------------------------------------------------------
-- STATO: NON APPLICATA al database vero. Dipende dalla 061 e dalla 063,
-- anch'esse non applicate. Serve il si' scritto di Filippo: aggiunge una policy
-- SELECT nuova (ticket_desk), rifa' quella di ticket_events e toglie una colonna
-- (tickets.assignee_name) dopo averne copiato il contenuto.
--
-- COSA CAMBIA
--  * Chi segue fa una domanda alla volta, il residente risponde anche con foto.
--    Il residente puo' sempre aggiungere un aggiornamento, anche con foto.
--  * La ditta che va sul posto e' un appunto interno: esce da tickets, che il
--    residente legge, ed entra in ticket_desk, che legge solo chi segue.
--  * Fino a tre orari da far scegliere.
--  * Chiedere un altro orario non cancella piu' la visita confermata: resta
--    valida finche' chi segue non accetta il cambio.
--  * Si puo' segnare "risolta" anche prima della visita fissata, se il lavoro
--    e' gia' stato fatto.
--
-- completions NON e' toccata.
-- ============================================================

ALTER TABLE public.tickets
  -- una domanda aperta alla volta; quando il residente risponde torna vuota
  ADD COLUMN question      text CHECK (char_length(question) BETWEEN 1 AND 500),
  ADD COLUMN question_by   text,
  ADD COLUMN question_at   timestamptz,
  -- novita' del residente che chi segue non ha ancora segnato come vista
  ADD COLUMN resident_news text CHECK (resident_news IN ('risposta', 'aggiornamento')),
  -- orario chiesto dal residente mentre la visita confermata resta valida
  ADD COLUMN change_slot   jsonb,
  ADD CONSTRAINT tickets_domanda_intera CHECK ((question IS NULL) = (question_at IS NULL)),
  ADD CONSTRAINT tickets_cambio_solo_confermata CHECK (change_slot IS NULL OR visit_state IS NOT DISTINCT FROM 'confermata'),
  DROP CONSTRAINT tickets_visit_fasce_numero,
  ADD CONSTRAINT tickets_visit_fasce_numero CHECK (visit_slots IS NULL OR (jsonb_typeof(visit_slots) = 'array' AND jsonb_array_length(visit_slots) BETWEEN 1 AND 3));

-- ---------- la ditta: solo per chi segue ----------
CREATE TABLE public.ticket_desk (
  ticket_id      uuid PRIMARY KEY REFERENCES public.tickets(id),
  assignee_name  text CHECK (char_length(assignee_name) BETWEEN 1 AND 80),
  assignee_phone text CHECK (char_length(assignee_phone) BETWEEN 5 AND 30),
  -- cosa ha detto la ditta; null = da sentire
  assignee_reply text CHECK (assignee_reply IN ('viene', 'aspetto')),
  -- l'ultima che ha detto di non poter venire
  declined_name  text CHECK (char_length(declined_name) BETWEEN 1 AND 80),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (assignee_name IS NOT NULL OR (assignee_phone IS NULL AND assignee_reply IS NULL))
);
ALTER TABLE public.ticket_desk ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ticket_desk FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ticket_desk TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ticket_desk TO service_role;

-- Stessa regola di ticket_reminders (063).
CREATE POLICY "ticket_desk: legge solo chi segue la segnalazione"
  ON public.ticket_desk FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.tickets t
     WHERE t.id = ticket_desk.ticket_id
       AND t.handler = CASE public.czero_user_role()
             WHEN 'super_admin'::public.user_role THEN 'impresa'
             WHEN 'admin'::public.user_role THEN 'amministratore' END
  ));

INSERT INTO public.ticket_desk (ticket_id, assignee_name)
SELECT t.id, t.assignee_name FROM public.tickets t WHERE t.assignee_name IS NOT NULL;
ALTER TABLE public.tickets DROP COLUMN assignee_name;

-- ---------- foto delle risposte ----------
ALTER TABLE public.ticket_photos
  -- nullo = foto inviate con la segnalazione
  ADD COLUMN event_id uuid REFERENCES public.ticket_events(id),
  DROP CONSTRAINT ticket_photos_ticket_id_position_key;
CREATE UNIQUE INDEX ticket_photos_prime_idx ON public.ticket_photos (ticket_id, position) WHERE event_id IS NULL;
CREATE UNIQUE INDEX ticket_photos_evento_idx ON public.ticket_photos (event_id, position) WHERE event_id IS NOT NULL;

-- ---------- eventi ----------
DROP POLICY "ticket_events: gli interni solo a chi li ha scritti" ON public.ticket_events;
ALTER TABLE public.ticket_events DROP COLUMN internal;
ALTER TABLE public.ticket_events DROP CONSTRAINT ticket_events_event_type_check;
ALTER TABLE public.ticket_events ADD CONSTRAINT ticket_events_event_type_check CHECK (event_type IN (
  'creata', 'presa_in_carico', 'appuntamento_fissato', 'risolta',
  'respinta', 'confermata', 'riaperta', 'impianto_indicato',
  'incaricato', 'prossima_azione', 'passata', 'collegata', 'scollegata',
  'orari_proposti', 'proposta_ritirata', 'orario_scelto', 'orario_alternativo', 'richiamata_chiesta',
  'alternativa_accettata', 'visita_annullata', 'visita_saltata', 'lavoro_parziale',
  'aggiornamento', 'dettagli_aggiunti',
  'promemoria_impostato', 'promemoria_modificato', 'promemoria_completato', 'promemoria_annullato',
  'domanda', 'risposta', 'novita_vista', 'cambio_rifiutato', 'ditta_tolta', 'ditta_risposta'
));
ALTER TABLE public.ticket_events ADD COLUMN internal boolean GENERATED ALWAYS AS (event_type IN (
  'impianto_indicato', 'collegata', 'scollegata',
  'promemoria_impostato', 'promemoria_modificato', 'promemoria_completato', 'promemoria_annullato',
  'incaricato', 'ditta_tolta', 'ditta_risposta', 'novita_vista'
)) STORED;
CREATE POLICY "ticket_events: gli interni solo a chi li ha scritti"
  ON public.ticket_events FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_events.ticket_id)
    AND (NOT ticket_events.internal OR (
      public.czero_user_role() IN ('super_admin'::public.user_role, 'admin'::public.user_role)
      AND ticket_events.actor_role = public.czero_user_role()))
  );

-- Stessa firma della 061 e della 063. Torna false, senza scrivere, se nel
-- frattempo la situazione e' cambiata o se l'atto non e' possibile adesso.
-- p_data: testo, data, fascia, fasce, rispondi_entro, presenza, incaricato,
-- telefono, risposta, domanda, foto, azione, sistema, handler, group_id.
-- visita_vista e' la situazione della visita che la persona aveva davanti: si
-- confronta e non si conserva. foto arriva come elenco di percorsi gia'
-- verificati: le righe vanno in ticket_photos, nello storico resta il numero.
CREATE OR REPLACE FUNCTION public.czero_ticket_act(
  p_ticket_id uuid, p_event text, p_from text, p_to text,
  p_actor_id uuid, p_actor_role public.user_role, p_actor_name text, p_data jsonb
) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_data   jsonb := COALESCE(p_data, '{}'::jsonb) - 'visita_vista' - 'foto';
  v_seen   text := p_data->>'visita_vista';
  v_photos jsonb := CASE WHEN p_event IN ('risposta', 'dettagli_aggiunti') THEN COALESCE(p_data->'foto', '[]'::jsonb) ELSE '[]'::jsonb END;
  v_slot   jsonb := p_data->'fascia';
  v_now    text := pg_catalog.to_char(pg_catalog.now() AT TIME ZONE 'Europe/Rome', 'YYYY-MM-DD HH24:MI');
  v_event  uuid;
  v_close  boolean := p_event IN ('risolta', 'respinta');
  -- chiudere, respingere o riaprire azzera l'aggiornamento promesso
  v_reset  boolean := p_event IN ('risolta', 'respinta', 'riaperta');
  v_fixed  boolean := p_event IN ('orario_scelto', 'alternativa_accettata', 'appuntamento_fissato');
  -- atti che cambiano la visita. orario_alternativo la cambia solo se non e' confermata.
  v_visit  boolean := v_reset OR v_fixed OR p_event IN ('orari_proposti', 'proposta_ritirata',
                        'visita_annullata', 'visita_saltata', 'lavoro_parziale');
BEGIN
  IF p_event = 'orario_alternativo' THEN
    SELECT COALESCE(t.visit_state, '') <> 'confermata' INTO v_visit FROM public.tickets t WHERE t.id = p_ticket_id FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;

  UPDATE public.tickets t SET
    status           = p_to,
    reply            = CASE WHEN v_close THEN v_data->>'testo'
                            WHEN p_event = 'riaperta' THEN NULL ELSE t.reply END,
    visit_state      = CASE WHEN NOT v_visit THEN t.visit_state
                            WHEN v_fixed THEN 'confermata'
                            WHEN p_event = 'orari_proposti' THEN 'proposta'
                            WHEN p_event = 'orario_alternativo' THEN 'alternativa'
                            WHEN p_event = 'visita_saltata' THEN 'da_riprogrammare' END,
    visit_slots      = CASE WHEN NOT v_visit THEN t.visit_slots
                            WHEN p_event = 'orari_proposti' THEN v_data->'fasce'
                            WHEN p_event = 'orario_alternativo' THEN pg_catalog.jsonb_build_array(v_slot) END,
    visit_reply_by   = CASE WHEN NOT v_visit THEN t.visit_reply_by
                            WHEN p_event = 'orari_proposti' THEN (v_data->>'rispondi_entro')::date END,
    visit_access     = CASE WHEN p_event = 'appuntamento_fissato' THEN COALESCE((v_data->>'presenza')::boolean, true)
                            WHEN p_event = 'orari_proposti' THEN true ELSE t.visit_access END,
    change_slot      = CASE WHEN v_visit OR p_event = 'cambio_rifiutato' THEN NULL
                            WHEN p_event = 'orario_alternativo' THEN v_slot ELSE t.change_slot END,
    -- la data di una visita fatta resta a caso chiuso; quella di una visita futura no
    appointment_date = CASE WHEN v_fixed THEN (v_slot->>'data')::date
                            WHEN v_close AND t.appointment_date::text || ' ' || t.appointment_time <= v_now THEN t.appointment_date
                            WHEN v_visit THEN NULL ELSE t.appointment_date END,
    appointment_time = CASE WHEN v_fixed THEN v_slot->>'dalle'
                            WHEN v_close AND t.appointment_date::text || ' ' || t.appointment_time <= v_now THEN t.appointment_time
                            WHEN v_visit THEN NULL ELSE t.appointment_time END,
    appointment_end  = CASE WHEN v_fixed THEN v_slot->>'alle'
                            WHEN v_close AND t.appointment_date::text || ' ' || t.appointment_time <= v_now THEN t.appointment_end
                            WHEN v_visit THEN NULL ELSE t.appointment_end END,
    next_action      = CASE WHEN p_event = 'prossima_azione' THEN v_data->>'azione'
                            WHEN v_reset OR p_event = 'aggiornamento' THEN NULL ELSE t.next_action END,
    next_action_date = CASE WHEN p_event = 'prossima_azione' THEN (v_data->>'data')::date
                            WHEN v_reset OR p_event = 'aggiornamento' THEN NULL ELSE t.next_action_date END,
    reopened         = CASE WHEN p_event = 'riaperta' THEN true
                            WHEN v_close OR p_event IN ('orari_proposti', 'appuntamento_fissato', 'prossima_azione') THEN false
                            ELSE t.reopened END,
    question         = CASE WHEN p_event = 'domanda' THEN v_data->>'testo'
                            WHEN p_event = 'risposta' OR v_reset THEN NULL ELSE t.question END,
    question_by      = CASE WHEN p_event = 'domanda' THEN p_actor_name
                            WHEN p_event = 'risposta' OR v_reset THEN NULL ELSE t.question_by END,
    question_at      = CASE WHEN p_event = 'domanda' THEN pg_catalog.now()
                            WHEN p_event = 'risposta' OR v_reset THEN NULL ELSE t.question_at END,
    resident_news    = CASE WHEN p_event = 'risposta' THEN 'risposta'
                            WHEN p_event = 'dettagli_aggiunti' THEN 'aggiornamento'
                            WHEN v_reset OR p_event IN ('novita_vista', 'domanda') THEN NULL ELSE t.resident_news END,
    sistema          = CASE WHEN p_event = 'impianto_indicato' THEN v_data->>'sistema' ELSE t.sistema END,
    handler          = CASE WHEN p_event = 'passata' THEN v_data->>'handler' ELSE t.handler END,
    group_id         = CASE WHEN p_event = 'collegata' THEN (v_data->>'group_id')::uuid
                            WHEN p_event = 'scollegata' THEN NULL ELSE t.group_id END,
    confirmed_at     = CASE WHEN p_event = 'confermata' THEN pg_catalog.now() ELSE t.confirmed_at END,
    updated_at       = pg_catalog.now()
  WHERE t.id = p_ticket_id AND t.status = p_from
    AND (v_seen IS NULL OR COALESCE(t.visit_state, '') = v_seen)
    AND (p_event NOT IN ('confermata', 'riaperta') OR t.confirmed_at IS NULL)
    AND CASE
      -- con una proposta aperta non si chiude; con una visita futura si chiude solo se il lavoro e' gia' fatto
      WHEN v_close THEN
        COALESCE(t.visit_state, '') NOT IN ('proposta', 'alternativa')
        AND NOT (p_event = 'respinta' AND COALESCE(t.visit_state, '') = 'confermata' AND t.appointment_date::text || ' ' || t.appointment_time > v_now)
      -- prima si dice com'e' andata la visita iniziata, poi se ne fissa un'altra
      WHEN p_event IN ('orari_proposti', 'appuntamento_fissato') THEN
        NOT (COALESCE(t.visit_state, '') = 'confermata' AND t.appointment_date::text || ' ' || t.appointment_time <= v_now)
      WHEN p_event IN ('visita_saltata', 'lavoro_parziale') THEN
        COALESCE(t.visit_state, '') = 'confermata' AND t.appointment_date::text || ' ' || t.appointment_time <= v_now
      WHEN p_event = 'orario_scelto' THEN
        COALESCE(t.visit_state, '') = 'proposta' AND t.visit_reply_by::text >= pg_catalog.left(v_now, 10)
        AND t.visit_slots @> pg_catalog.jsonb_build_array(v_slot)
      WHEN p_event = 'alternativa_accettata' THEN
        (COALESCE(t.visit_state, '') = 'alternativa' AND t.visit_slots->0 = v_slot)
        OR (COALESCE(t.visit_state, '') = 'confermata' AND t.change_slot = v_slot)
      WHEN p_event = 'cambio_rifiutato' THEN t.change_slot IS NOT NULL AND t.change_slot = v_slot
      WHEN p_event = 'orario_alternativo' THEN
        COALESCE(t.visit_state, '') IN ('proposta', 'alternativa')
        OR (COALESCE(t.visit_state, '') = 'confermata' AND t.visit_access AND t.appointment_date::text || ' ' || t.appointment_time > v_now)
      WHEN p_event = 'proposta_ritirata' THEN COALESCE(t.visit_state, '') = 'proposta'
      WHEN p_event = 'visita_annullata' THEN COALESCE(t.visit_state, '') = 'confermata'
      -- si risponde alla domanda che si aveva davanti, non a una arrivata dopo
      WHEN p_event = 'risposta' THEN t.question IS NOT NULL AND t.question = v_data->>'domanda'
      WHEN p_event = 'novita_vista' THEN t.resident_news IS NOT NULL
      WHEN p_event = 'richiamata_chiesta' THEN false
      ELSE true END
    -- una pratica raccoglie solo segnalazioni della sua residenza
    AND (p_event <> 'collegata' OR EXISTS (
      SELECT 1 FROM public.ticket_groups g
       WHERE g.id = (v_data->>'group_id')::uuid AND g.residence_id = t.residence_id));
  IF NOT FOUND THEN RETURN false; END IF;

  -- un promemoria solo: il nuovo sostituisce il vecchio, chi passa la pratica non lo lascia all'altro
  IF p_event IN ('promemoria_impostato', 'promemoria_modificato') THEN
    INSERT INTO public.ticket_reminders (ticket_id, text, due_date)
    VALUES (p_ticket_id, v_data->>'testo', (v_data->>'data')::date)
    ON CONFLICT (ticket_id) DO UPDATE SET text = EXCLUDED.text, due_date = EXCLUDED.due_date, updated_at = pg_catalog.now();
  ELSIF p_event IN ('promemoria_completato', 'promemoria_annullato', 'risolta', 'respinta', 'passata') THEN
    DELETE FROM public.ticket_reminders r WHERE r.ticket_id = p_ticket_id;
  END IF;

  IF p_event = 'incaricato' THEN
    INSERT INTO public.ticket_desk (ticket_id, assignee_name, assignee_phone)
    VALUES (p_ticket_id, v_data->>'incaricato', v_data->>'telefono')
    ON CONFLICT (ticket_id) DO UPDATE SET assignee_name = EXCLUDED.assignee_name, assignee_phone = EXCLUDED.assignee_phone,
      assignee_reply = NULL, updated_at = pg_catalog.now();
  ELSIF p_event = 'ditta_tolta' THEN
    UPDATE public.ticket_desk d SET assignee_name = NULL, assignee_phone = NULL, assignee_reply = NULL, updated_at = pg_catalog.now()
     WHERE d.ticket_id = p_ticket_id;
  ELSIF p_event = 'ditta_risposta' THEN
    UPDATE public.ticket_desk d SET
      declined_name  = CASE WHEN v_data->>'risposta' = 'non_puo' THEN d.assignee_name ELSE d.declined_name END,
      assignee_reply = CASE WHEN v_data->>'risposta' = 'non_puo' THEN NULL ELSE v_data->>'risposta' END,
      assignee_phone = CASE WHEN v_data->>'risposta' = 'non_puo' THEN NULL ELSE d.assignee_phone END,
      assignee_name  = CASE WHEN v_data->>'risposta' = 'non_puo' THEN NULL ELSE d.assignee_name END,
      updated_at     = pg_catalog.now()
     WHERE d.ticket_id = p_ticket_id AND d.assignee_name IS NOT NULL;
  ELSIF p_event = 'passata' THEN
    DELETE FROM public.ticket_desk d WHERE d.ticket_id = p_ticket_id;
  ELSIF v_fixed OR p_event IN ('orari_proposti', 'visita_annullata', 'visita_saltata', 'lavoro_parziale', 'riaperta') THEN
    -- cambiato l'orario, quello che la ditta aveva detto non vale piu'
    UPDATE public.ticket_desk d SET assignee_reply = NULL, updated_at = pg_catalog.now() WHERE d.ticket_id = p_ticket_id;
  END IF;

  INSERT INTO public.ticket_events (ticket_id, event_type, actor_id, actor_role, actor_name, payload)
  VALUES (p_ticket_id, p_event, p_actor_id, p_actor_role, p_actor_name, pg_catalog.jsonb_strip_nulls(
    v_data || CASE WHEN pg_catalog.jsonb_array_length(v_photos) > 0
                   THEN pg_catalog.jsonb_build_object('foto', pg_catalog.jsonb_array_length(v_photos)) ELSE '{}'::jsonb END))
  RETURNING id INTO v_event;

  INSERT INTO public.ticket_photos (ticket_id, event_id, storage_path, position)
  SELECT p_ticket_id, v_event, x.path, x.ord::smallint
    FROM pg_catalog.jsonb_array_elements_text(v_photos) WITH ORDINALITY AS x(path, ord);
  RETURN true;
END;
$$;

NOTIFY pgrst, 'reload schema';
