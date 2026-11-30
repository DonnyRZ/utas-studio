"""Initialize only this application's roles/extensions, without printing credential values."""
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit, unquote

def url(path, expected):
    lines = Path(path).read_text().splitlines()
    values = [line.split('=', 1)[1] for line in lines if line.startswith('DATABASE_URL=')]
    if len(values) != 1: raise ValueError('Database URL assignment')
    parsed = urlsplit(values[0])
    password = unquote(parsed.password or '')
    if parsed.username != expected or parsed.hostname != '127.0.0.1' or parsed.path != '/utas_studio' \
            or parsed.query or parsed.fragment or not re.fullmatch(r'[a-f0-9]{64}', password):
        raise ValueError('Unexpected bootstrap URL')
    return password

try:
    app = url(sys.argv[1], 'utas_app'); owner = url(sys.argv[2], 'utas_owner')
    if app == owner: raise ValueError('Role passwords must differ')
    sql = """BEGIN;
    SELECT pg_advisory_xact_lock(902456);
    DO $roles$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='utas_owner') THEN
        CREATE ROLE utas_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '%s';
      END IF;
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='utas_app') THEN
        CREATE ROLE utas_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '%s';
      END IF;
      IF EXISTS (SELECT FROM pg_roles WHERE rolname IN ('utas_owner','utas_app') AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)) THEN
        RAISE EXCEPTION 'Unexpected elevated application role';
      END IF;
    END $roles$;
    CREATE EXTENSION IF NOT EXISTS vector;
    ALTER DATABASE utas_studio OWNER TO utas_owner;
    REVOKE ALL ON DATABASE utas_studio FROM PUBLIC;
    GRANT CONNECT, TEMPORARY ON DATABASE utas_studio TO utas_owner, utas_app;
    GRANT CREATE ON DATABASE utas_studio TO utas_app;
    ALTER SCHEMA public OWNER TO utas_owner;
    REVOKE ALL ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO utas_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO utas_app;
    GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO utas_app;
    ALTER DEFAULT PRIVILEGES FOR ROLE utas_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO utas_app;
    ALTER DEFAULT PRIVILEGES FOR ROLE utas_owner IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO utas_app;
    COMMIT;""" % (owner, app)
    container = os.environ.get('UTAS_DB_CONTAINER', 'utas-prod-postgres')
    if not re.fullmatch(r'[a-zA-Z0-9_-]+', container): raise ValueError('Container name')
    result = subprocess.run(['docker','exec','-i',container,'psql','-X','-v','ON_ERROR_STOP=1','-U','utas_admin','-d','utas_studio'],
                            input=sql, stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True)
    if result.returncode: raise RuntimeError('Bootstrap failed')
    print('Database roles/extensions ready; credentials not printed.')
except Exception:
    print('Database bootstrap failed; review private configuration and elevated roles.', file=sys.stderr)
    sys.exit(1)
