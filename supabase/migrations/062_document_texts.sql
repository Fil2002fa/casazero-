-- ============================================================
-- 062 — Testo dei documenti per la ricerca del residente
-- ------------------------------------------------------------
-- STATO: NON APPLICATA al database vero. Additiva: due tabelle nuove, nessuna
-- policy, nessun accesso per gli utenti. Le legge e le scrive solo il server.
--
--  document_texts  copia del testo di ogni PDF, pagina per pagina, per non
--                  rileggere il file a ogni ricerca. Si cancella col documento.
--                  Chi puo' cercarci lo decide la RLS su `documents`: il server
--                  usa solo i testi dei documenti che il residente vede.
--  answer_usage    quante risposte AI ha chiesto una persona, e quando. Serve al
--                  tetto giornaliero. La domanda NON si salva.
-- ============================================================

CREATE TABLE public.document_texts (
  document_id  uuid PRIMARY KEY REFERENCES public.documents(id) ON DELETE CASCADE,
  -- se il file cambia, il testo va riletto
  storage_path text NOT NULL,
  status       text NOT NULL CHECK (status IN ('ok', 'scansione', 'non_leggibile')),
  pages        jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(pages) = 'array'),
  extracted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.answer_usage (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX answer_usage_profile_idx ON public.answer_usage (profile_id, created_at DESC);

ALTER TABLE public.document_texts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.answer_usage   ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.document_texts, public.answer_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_texts, public.answer_usage TO service_role;

NOTIFY pgrst, 'reload schema';
