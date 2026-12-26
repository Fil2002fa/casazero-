-- ============================================================
-- 063 — Segnalazioni: appuntamento concordato e promemoria interno
-- ------------------------------------------------------------
-- STATO: NON APPLICATA al database vero. Dipende dalla 061, anch'essa non
-- applicata. Serve il si' scritto di Filippo: aggiunge una policy SELECT nuova
-- (ticket_reminders) e ne restringe una (ticket_events).
--
-- COSA CAMBIA
--  * L'appuntamento ha una vita sua: proposto, scelto dal residente, spostato,
--    saltato. Lo stato della segnalazione resta quello della 061.
--  * next_action e next_action_date sono SOLO l'aggiornamento promesso al
--    residente. Il promemoria di lavoro sta in ticket_reminders: uno per
--    segnalazione, e lo legge solo chi la segue.
--  * Gli eventi interni non si leggono piu' dal residente nemmeno chiamando i
--    dati direttamente. Prima li nascondeva solo la pagina.
--  * Non si chiude con una proposta aperta o una visita futura: lo impedisce
--    czero_ticket_act, non solo il pulsante.
--
-- completions NON e' toccata.
-- ============================================================

ALTER TABLE public.tickets
  ADD COLUMN visit_state     text CHECK (visit_state IN ('proposta', 'alternativa', 'richiamata', 'confermata', 'da_riprogrammare')),
  -- [{data, dalle, alle}]: una o due fasce dell'impresa, oppure quella chiesta dal residente
  ADD COLUMN visit_slots     jsonb,
  ADD COLUMN visit_reply_by  date,
  ADD COLUMN visit_access    boolean NOT NULL DEFAULT true,
  -- appointment_time e' l'inizio della fascia di arrivo, questo e' la fine
  ADD COLUMN appointment_end text CHECK (appointment_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  ADD COLUMN reopened        boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT tickets_visit_aperta CHECK (visit_state IS NULL OR status = 'in_lavorazione'),
  ADD CONSTRAINT tickets_visit_fasce CHECK ((visit_state IS NOT NULL AND visit_state IN ('proposta', 'alternativa')) = (visit_slots IS NOT NULL)),
  ADD CONSTRAINT tickets_visit_fasce_numero CHECK (visit_slots IS NULL OR (jsonb_typeof(visit_slots) = 'array' AND jsonb_array_length(visit_slots) BETWEEN 1 AND 2)),
  ADD CONSTRAINT tickets_visit_scadenza CHECK (visit_state IS DISTINCT FROM 'proposta' OR visit_reply_by IS NOT NULL),
  ADD CONSTRAINT tickets_visit_confermata CHECK (visit_state IS DISTINCT FROM 'confermata' OR (appointment_date IS NOT NULL AND appointment_time IS NOT NULL));

CREATE TABLE public.ticket_reminders (
  ticket_id  uuid PRIMARY KEY REFERENCES public.tickets(id),
  text       text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 120),
  due_date   date NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ticket_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ticket_reminders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ticket_reminders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ticket_reminders TO service_role;

-- La subquery applica le policy di tickets; in piu', solo chi la segue.
CREATE POLICY "ticket_reminders: legge solo chi segue la segnalazione"
  ON public.ticket_reminders FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.tickets t
     WHERE t.id = ticket_reminders.ticket_id
       AND t.handler = CASE public.czero_user_role()
             WHEN 'super_admin'::public.user_role THEN 'impresa'
             WHEN 'admin'::public.user_role THEN 'amministratore' END
  ));

ALTER TABLE public.ticket_events DROP CONSTRAINT ticket_events_event_type_check;
ALTER TABLE public.ticket_events ADD CONSTRAINT ticket_events_event_type_check CHECK (event_type IN (
  'creata', 'presa_in_carico', 'appuntamento_fissato', 'risolta',
  'respinta', 'confermata', 'riaperta', 'impianto_indicato',
  'incaricato', 'prossima_azione', 'passata', 'collegata', 'scollegata',
  'orari_proposti', 'proposta_ritirata', 'orario_scelto', 'orario_alternativo', 'richiamata_chiesta',
  'alternativa_accettata', 'visita_annullata', 'visita_saltata', 'lavoro_parziale',
  'aggiornamento', 'dettagli_aggiunti',
  'promemoria_impostato', 'promemoria_modificato', 'promemoria_completato', 'promemoria_annullato'
));
ALTER TABLE public.ticket_events ADD COLUMN internal boolean GENERATED ALWAYS AS (event_type IN (
  'impianto_indicato', 'collegata', 'scollegata',
  'promemoria_impostato', 'promemoria_modificato', 'promemoria_completato', 'promemoria_annullato'
)) STORED;

DROP POLICY "ticket_events: legge chi vede la segnalazione" ON public.ticket_events;
CREATE POLICY "ticket_events: gli interni solo a chi li ha scritti"
  ON public.ticket_events FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_events.ticket_id)
    AND (NOT ticket_events.internal OR (
      public.czero_user_role() IN ('super_admin'::public.user_role, 'admin'::public.user_role)
      AND ticket_events.actor_role = public.czero_user_role()))
  );

-- Stessa firma della 061. Torna false, senza scrivere, se nel frattempo la
-- situazione e' cambiata o se l'atto non e' possibile adesso.
-- p_data: testo, data, fascia, fasce, rispondi_entro, presenza, incaricato,
-- azione, sistema, handler, group_id. visita_vista e' la situazione della
-- visita che la persona aveva davanti: si confronta e non si conserva.
CREATE OR REPLACE FUNCTION public.czero_ticket_act(
  p_ticket_id uuid, p_event text, p_from text, p_to text,
  p_actor_id uuid, p_actor_role public.user_role, p_actor_name text, p_data jsonb
) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_data   jsonb := COALESCE(p_data, '{}'::jsonb) - 'visita_vista';
  v_seen   text := p_data->>'visita_vista';
  v_slot   jsonb := p_data->'fascia';
  v_now    text := pg_catalog.to_char(pg_catalog.now() AT TIME ZONE 'Europe/Rome', 'YYYY-MM-DD HH24:MI');
  -- chiudere, respingere o riaprire azzera l'aggiornamento promesso
  v_reset  boolean := p_event IN ('risolta', 'respinta', 'riaperta');
  v_fixed  boolean := p_event IN ('orario_scelto', 'alternativa_accettata', 'appuntamento_fissato');
  -- atti che cambiano la visita
  v_visit  boolean := v_reset OR v_fixed OR p_event IN ('orari_proposti', 'proposta_ritirata', 'orario_alternativo',
                        'richiamata_chiesta', 'visita_annullata', 'visita_saltata', 'lavoro_parziale');
BEGIN
  UPDATE public.tickets t SET
    status           = p_to,
    reply            = CASE WHEN p_event IN ('risolta', 'respinta') THEN v_data->>'testo'
                            WHEN p_event = 'riaperta' THEN NULL ELSE t.reply END,
    visit_state      = CASE WHEN NOT v_visit THEN t.visit_state
                            WHEN v_fixed THEN 'confermata'
                            WHEN p_event = 'orari_proposti' THEN 'proposta'
                            WHEN p_event = 'orario_alternativo' THEN 'alternativa'
                            WHEN p_event = 'richiamata_chiesta' THEN 'richiamata'
                            WHEN p_event = 'visita_saltata' THEN 'da_riprogrammare' END,
    visit_slots      = CASE WHEN NOT v_visit THEN t.visit_slots
                            WHEN p_event = 'orari_proposti' THEN v_data->'fasce'
                            WHEN p_event = 'orario_alternativo' THEN pg_catalog.jsonb_build_array(v_slot) END,
    visit_reply_by   = CASE WHEN NOT v_visit THEN t.visit_reply_by
                            WHEN p_event = 'orari_proposti' THEN (v_data->>'rispondi_entro')::date END,
    visit_access     = CASE WHEN p_event = 'appuntamento_fissato' THEN COALESCE((v_data->>'presenza')::boolean, true)
                            WHEN p_event = 'orari_proposti' THEN true ELSE t.visit_access END,
    -- la data di una visita fatta resta finche' il caso e' chiuso
    appointment_date = CASE WHEN v_fixed THEN (v_slot->>'data')::date
                            WHEN v_visit AND p_event NOT IN ('risolta', 'respinta') THEN NULL ELSE t.appointment_date END,
    appointment_time = CASE WHEN v_fixed THEN v_slot->>'dalle'
                            WHEN v_visit AND p_event NOT IN ('risolta', 'respinta') THEN NULL ELSE t.appointment_time END,
    appointment_end  = CASE WHEN v_fixed THEN v_slot->>'alle'
                            WHEN v_visit AND p_event NOT IN ('risolta', 'respinta') THEN NULL ELSE t.appointment_end END,
    next_action      = CASE WHEN p_event = 'prossima_azione' THEN v_data->>'azione'
                            WHEN v_reset OR p_event = 'aggiornamento' THEN NULL ELSE t.next_action END,
    next_action_date = CASE WHEN p_event = 'prossima_azione' THEN (v_data->>'data')::date
                            WHEN v_reset OR p_event = 'aggiornamento' THEN NULL ELSE t.next_action_date END,
    reopened         = CASE WHEN p_event = 'riaperta' THEN true
                            WHEN p_event IN ('risolta', 'respinta', 'orari_proposti', 'appuntamento_fissato', 'prossima_azione') THEN false
                            ELSE t.reopened END,
    assignee_name    = CASE WHEN p_event = 'incaricato' THEN v_data->>'incaricato' ELSE t.assignee_name END,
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
      -- si chiude solo senza proposte aperte e senza visite future
      WHEN p_event IN ('risolta', 'respinta') THEN
        COALESCE(t.visit_state, '') NOT IN ('proposta', 'alternativa')
        AND NOT (COALESCE(t.visit_state, '') = 'confermata' AND t.appointment_date::text || ' ' || t.appointment_time > v_now)
      -- prima si dice com'e' andata la visita iniziata, poi se ne fissa un'altra
      WHEN p_event IN ('orari_proposti', 'appuntamento_fissato') THEN
        NOT (COALESCE(t.visit_state, '') = 'confermata' AND t.appointment_date::text || ' ' || t.appointment_time <= v_now)
      WHEN p_event IN ('visita_saltata', 'lavoro_parziale') THEN
        COALESCE(t.visit_state, '') = 'confermata' AND t.appointment_date::text || ' ' || t.appointment_time <= v_now
      WHEN p_event = 'orario_scelto' THEN
        COALESCE(t.visit_state, '') = 'proposta' AND t.visit_reply_by::text >= pg_catalog.left(v_now, 10)
        AND t.visit_slots @> pg_catalog.jsonb_build_array(v_slot)
      WHEN p_event = 'alternativa_accettata' THEN
        COALESCE(t.visit_state, '') = 'alternativa' AND t.visit_slots->0 = v_slot
      WHEN p_event IN ('orario_alternativo', 'richiamata_chiesta') THEN
        COALESCE(t.visit_state, '') IN ('proposta', 'alternativa', 'richiamata')
        OR (COALESCE(t.visit_state, '') = 'confermata' AND t.visit_access AND t.appointment_date::text || ' ' || t.appointment_time > v_now)
      WHEN p_event = 'proposta_ritirata' THEN COALESCE(t.visit_state, '') = 'proposta'
      WHEN p_event = 'visita_annullata' THEN COALESCE(t.visit_state, '') = 'confermata'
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

  INSERT INTO public.ticket_events (ticket_id, event_type, actor_id, actor_role, actor_name, payload)
  VALUES (p_ticket_id, p_event, p_actor_id, p_actor_role, p_actor_name, pg_catalog.jsonb_strip_nulls(v_data));
  RETURN true;
END;
$$;

NOTIFY pgrst, 'reload schema';
