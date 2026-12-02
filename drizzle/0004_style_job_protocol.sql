ALTER TABLE studio_jobs ADD COLUMN IF NOT EXISTS protocol_version integer NOT NULL DEFAULT 1 CHECK (protocol_version >= 1);

-- A restored pre-style web can enqueue new work after rollback cancellation.
-- Its worker ignores style snapshots. Reject those new style jobs at insertion,
-- while retaining the old web/worker's ability to create free-writing jobs.
CREATE OR REPLACE FUNCTION public.utas_require_style_job_protocol() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.kind IN ('generate','replace') AND NEW.protocol_version < 2
     AND EXISTS (SELECT FROM public.batches b WHERE b.id=NEW.batch_id AND b.style_context IS NOT NULL) THEN
    RAISE EXCEPTION 'Reference-style jobs require a compatible application version'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS utas_style_job_protocol ON studio_jobs;
CREATE TRIGGER utas_style_job_protocol BEFORE INSERT ON studio_jobs
  FOR EACH ROW EXECUTE FUNCTION public.utas_require_style_job_protocol();
