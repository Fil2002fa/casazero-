-- CasaZero 060: chiave di deduplica delle notifiche (B40). Solo aggiunte:
-- colonna nullable e indice unico parziale. Le righe esistenti restano NULL.
-- STATO: NON ancora applicata in produzione. Il codice funziona anche senza.
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS dedup_key text;
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedup_key_uniq
  ON public.notifications (dedup_key) WHERE dedup_key IS NOT NULL;
