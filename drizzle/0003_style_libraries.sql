CREATE TABLE IF NOT EXISTS style_libraries (
  id serial PRIMARY KEY, name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS style_library_name ON style_libraries (lower(trim(name)));
ALTER TABLE examples ADD COLUMN IF NOT EXISTS library_id integer REFERENCES style_libraries(id);
ALTER TABLE blueprints ADD COLUMN IF NOT EXISTS library_id integer REFERENCES style_libraries(id);
ALTER TABLE studio_jobs ADD COLUMN IF NOT EXISTS library_id integer REFERENCES style_libraries(id);
ALTER TABLE batches ADD COLUMN IF NOT EXISTS style_context jsonb;
CREATE INDEX IF NOT EXISTS examples_library ON examples(library_id) WHERE NOT archived;
CREATE INDEX IF NOT EXISTS blueprints_library ON blueprints(library_id, mode, id DESC);

-- The previous web may still insert rows while the new slot is starting.
-- Attach omitted legacy library IDs lazily, without creating an empty library
-- or assigning generation jobs to a reference style.
CREATE OR REPLACE FUNCTION public.utas_legacy_library_id() RETURNS integer
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE legacy_id integer;
BEGIN
  INSERT INTO public.style_libraries(name) VALUES ('Gaya sebelumnya')
    ON CONFLICT (lower(trim(name))) DO UPDATE SET name=style_libraries.name
    RETURNING id INTO legacy_id;
  RETURN legacy_id;
END $$;

CREATE OR REPLACE FUNCTION public.utas_assign_legacy_library() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_TABLE_NAME='studio_jobs' THEN
    IF NEW.kind<>'analyze' THEN RETURN NEW; END IF;
  END IF;
  IF NEW.library_id IS NULL THEN NEW.library_id=public.utas_legacy_library_id(); END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS utas_legacy_example ON examples;
CREATE TRIGGER utas_legacy_example BEFORE INSERT ON examples
  FOR EACH ROW EXECUTE FUNCTION public.utas_assign_legacy_library();
DROP TRIGGER IF EXISTS utas_legacy_blueprint ON blueprints;
CREATE TRIGGER utas_legacy_blueprint BEFORE INSERT ON blueprints
  FOR EACH ROW EXECUTE FUNCTION public.utas_assign_legacy_library();
DROP TRIGGER IF EXISTS utas_legacy_analysis ON studio_jobs;
CREATE TRIGGER utas_legacy_analysis BEFORE INSERT ON studio_jobs
  FOR EACH ROW EXECUTE FUNCTION public.utas_assign_legacy_library();

-- Keep previous examples, blueprint versions, and analysis jobs together.
DO $$
DECLARE legacy_id integer;
BEGIN
  IF EXISTS (SELECT FROM examples WHERE library_id IS NULL)
     OR EXISTS (SELECT FROM blueprints WHERE library_id IS NULL)
     OR EXISTS (SELECT FROM studio_jobs WHERE library_id IS NULL AND kind='analyze') THEN
    legacy_id=public.utas_legacy_library_id();
    UPDATE examples SET library_id=legacy_id WHERE library_id IS NULL;
    UPDATE blueprints SET library_id=legacy_id WHERE library_id IS NULL;
    UPDATE studio_jobs SET library_id=legacy_id WHERE library_id IS NULL AND kind='analyze';
  END IF;
END $$;
