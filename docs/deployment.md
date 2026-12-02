# Production deployment

Utas Studio has one environment, `prod`, on VPS `202.155.17.2`. There is no
staging branch or environment. Public ingress uses `utas-studio.my.id`, with
`www.utas-studio.my.id` redirecting to the primary HTTPS origin. An independent
Caddy HTTPS edge proxies to the stable loopback gateway. Application slots and
database listeners remain restricted to `127.0.0.1`.

## Release path

1. Create a topic branch such as `fix/example` or `ci/example`, then a PR to
   `main` in this repository. Fork PRs cannot execute anything on the VPS.
2. GitHub-hosted `checks` runs PostgreSQL/pgvector migrations, unit/integration
   tests, typecheck, deployment failure tests, Next.js and worker compilation.
   OpenAI responses are fixtures; no paid model calls are part of CI.
   The disposable CI database uses trust authentication only on runner loopback;
   production always has generated private passwords and separate roles.
3. The installed dependency tree is pruned, and the compiled runtime is assembled
   using Next standalone, static/public assets and bundled worker/migration entry
   points. Docker copies this artifact without installing dependencies or building.
4. Container smoke checks database health, revision, HTML/JS/CSS and a queued demo
   job producing 25 drafts. No Playwright, Chromium, screenshots or UI matrices run
   in CI or on the VPS. PR checks never publish or deploy an image.
5. Use native per-PR auto-merge with **merge commit**, without `--admin`. `checks`
   and `branch-policy` must pass. Direct push, force push and deletion of `main`
   are protected. Failed checks are fixed on the same topic branch.
6. After merge, the push run exports the single tested Docker image. `package`
   checks merged-PR provenance and the current head of `main`, loads that image
   and verifies its image ID before publishing to GHCR. There is no second build.
7. `deploy` uses the dedicated `utas-studio-deploy` runner, the `prod` Environment
   restricted to `main`, and the automatic `GITHUB_TOKEN`. The runner's account is
   `utas-deploy`, not root. No persistent PAT or workflow SSH key is needed.

The VPS reuses an exact local image ID when available. Otherwise it preloads the
tested image artifact from the same workflow run, avoiding slow GHCR blob transfer
on this provider. The archive is split into five distinct parts and downloaded in
parallel through the official artifact action. Assembly requires the full archive
SHA-256 from the checks job before Docker loads anything. Part filenames do not
overlap during extraction. Expired/unavailable artifacts can use GHCR for that exact image;
every transport must match the expected image ID, revision and source before
database or traffic mutation. A corrupt artifact or mismatched ID fails deployment.
No image is rebuilt on the VPS. Configuration-only reruns reuse the local image.
Archives use gzip level 6 to reduce bytes over the slow VPS route without adding
another decompressor or skipping validation. Publishing removes the five downloaded
parts and assembled archive on success or failure; these files are also gitignored.
The deployment timeout is bounded at 45 minutes to allow an initial image transfer
over this VPS's slow international route plus graceful worker shutdown. Health
and migration timeouts remain short; this does not let an unhealthy app pass.

Only the verified current merge commit can publish/deploy. Superseded runs stop
before replacement. GitHub concurrency never cancels a running deployment; a VPS
`flock` also serializes mutation. Required checks and protections are not bypassed.

## VPS layout and private configuration

```text
/opt/actions-runner/utas-studio/       # runner and checkout, never inside shared
/var/www/utas-studio/prod/
  shared/                            # 0700, utas-deploy
    api.env                          # runtime, 0600
    migrate.env                      # migration owner URL, 0600
    postgres.env                     # PostgreSQL bootstrap admin, 0600
    compose.env                      # validated numeric ports, 0600
  releases/<commit>/                 # operations for a verified release
  gateway/                           # Caddy, route pointer and immutable assets
  assets-manifests/
  backups/                           # private pg_dump archives, never auto-restored
  active-image, active-commit, active-slot
  rollback-image, rollback-commit
```

Use `infra/deploy/*.env.example` as templates, generating separate random database
passwords on the VPS. Never source these files as shell code, commit them, print
them, or put secrets into job arguments/history. Every release checks ownership
and group/other permission bits. Web/worker containers run as the image's `node`
user, with read-only root filesystems, restricted capabilities and rotated logs.
PostgreSQL uses its own service account and persistent data volume.

Default ports:

| Purpose | Loopback port |
|---|---:|
| Stable gateway | 17431 |
| Blue web | 17432 |
| Green web | 17433 |
| PostgreSQL 17 / pgvector | 15432 |

The PostgreSQL container `utas-prod-postgres` owns the persistent named volume
`utas-prod-postgres`. `utas_admin`, `utas_owner`, and `utas_app` have different
passwords. Owner/application roles are not superusers and do not bypass RLS.
The application role has DML/sequence privileges and can create its pg-boss queue
schema. App migrations use `utas_owner`; extensions are bootstrapped by admin.
New app-table/sequence privileges follow owner default privileges.

`api.env` initially uses explicit `UTAS_MODE=demo` and an empty OpenAI key. Set an
application-specific key and `UTAS_MODE=live` privately when live AI is requested;
models are configured through the existing environment fields. Do not reuse keys
from another application's server without authorization. Apply changes through a
deployment rerun so both new web and worker containers read the same new values.

## Blue-green, data safety and rollback

The database stays running independently of application slots. Each release
reuses a stable `infrastructure/database.compose.yaml`; changing that configuration
requires planned database maintenance rather than silently recreating PostgreSQL.
Each release
first verifies the old gateway, creates a custom-format database backup and checks
its archive, then drains the previous worker before migrations and candidate
startup. The previous web continues serving. Migration failure resumes that
worker. Migrations use bounded lock/statement timeouts and must remain compatible with
both versions; schema reversal and automatic database restore are prohibited.

The inactive slot starts web and pg-boss worker from the same image and private
environment. Worker readiness requires a fresh heartbeat after successful queue
startup/dispatch. Candidate health, actual app bundles and database readiness must
pass before an atomic gateway route pointer switch. The gateway configuration and
container remain constant on routine releases. There is no proxy restart.

After switching, gateway checks run again, plus public HTTPS checks when the
`prod` Environment variable `APP_URL` is configured. A pre-commit failure restores
the old pointer and stops only the failed candidate. Before the previous worker
resumes, a scoped helper atomically cancels unfinished reference-style jobs in
both the app and pg-boss records. Saved references and drafts remain intact;
those jobs show a retryable failure instead of being interpreted by an older
worker as free writing. The database also fences subsequent generation or
replacement jobs for those style batches: new applications explicitly write job
protocol 2, while omitted legacy protocol values default to 1 and are rejected
for a persisted style snapshot. This protection remains after the cancellation
snapshot, so an older web cannot silently enqueue fresh free-writing work for a
styled batch following rollback. Its free-writing jobs remain usable; changing
styled batches requires a compatible application release. Human edits are not
treated as automatic regeneration. Free-writing jobs and other modes are retained.
If the candidate cannot stop or queue settlement fails, the previous worker stays
stopped for manual recovery. A failed first release
removes its pointer and reports failure. It never restores a database automatically.
If committing the release markers fails, their previous state is restored along
with the route; a partly written marker cannot label old traffic as the new release.
After success, the previous web and stopped worker are removed; the pg-boss
queue and completed drafts persist in DB. Worker draining allows up to five minutes.
Jobs retain pg-boss retry/at-least-once semantics; this is not an exactly-once claim.

Next assets for active and rollback revisions remain available, preventing stale
pages from immediately losing their hashed JS/CSS. Missing/unsafe manifests stop
cleanup without deleting protected assets. Image cleanup only removes unused
`ghcr.io/donnyrz/utas-studio:prod-sha-*` tags with matching source labels, retaining
active, one rollback, and all container-used images. Never run global Docker prune
or delete database volumes. Backups are retained until a retention policy is agreed.

For rollback, inspect the active/rollback markers and database compatibility,
then run the existing rollback image through the same `deploy.sh` with its actual
image ID and matching revision, as `utas-deploy`, under the same lock. Do not
rebuild old source or hand-edit active markers to bypass readiness.
Images must advertise the supported queue protocol. Pre-style images lack that
capability and are rejected before changing the active release; returning to
one requires planned queue compatibility work. Automatic failure recovery during
the first style release uses its new helper before resuming the previous worker.

## Operations and checks

```sh
systemctl is-active actions.runner.DonnyRZ-utas-studio.utas-studio-prod.service
sudo -u utas-deploy docker ps --filter name=utas-prod
curl --fail http://127.0.0.1:17431/api/health
```

Run `npm run check`, `npm test`, `npm run test:deployment`, and `npm run build`
locally as appropriate. Full DB integration requires a disposable `_test` database.
Linux deployment tests cover invalid/private config, immutable assets, real HTTP
response bodies, migration/candidate/public failure and occupied-slot safety.
Windows skips Linux-only shell/symlink tests; the required GitHub Linux job runs them.

## HTTPS operations

DNS: `utas-studio.my.id` A → `202.155.17.2`; `www.utas-studio.my.id` CNAME →
`utas-studio.my.id`. Public ports 80/443 belong only to container `utas-prod-https`.
HTTP redirects to HTTPS; the HTTPS `www` origin redirects to the primary origin.
The application retains its configured runtime mode and workspace access;
HTTPS itself does not add authentication or enable paid AI.

Root installs `infra/deploy/https.Caddyfile` as `/etc/utas-studio/https/Caddyfile`
and `https.compose.yaml` as `/etc/utas-studio/https/compose.yaml` (0644). Existing
files must be reviewed and backed up before replacement. Certificate storage is
`/var/lib/utas-studio/https/{data,config}`, owned by `utas-deploy`, mode 0700;
do not print or remove its private keys. The Caddy container runs as that user,
with a read-only root filesystem and only NET_BIND_SERVICE added. Its `/data`
and `/config` mounts are persistent and writable. Automatic HTTPS obtains and
renews public Let's Encrypt certificates without a separate Certbot cron.

After creating those directories, validate before starting the independent edge:

```sh
export DEPLOY_UID=$(id -u utas-deploy) DEPLOY_GID=$(id -g utas-deploy)
export HTTPS_CONFIG_DIR=/etc/utas-studio/https
export HTTPS_DATA_DIR=/var/lib/utas-studio/https
docker compose -p utas-prod-https -f "$HTTPS_CONFIG_DIR/compose.yaml" run --rm --no-deps https caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker compose -p utas-prod-https -f "$HTTPS_CONFIG_DIR/compose.yaml" up -d --no-build
```

The edge has `restart: unless-stopped`, and Docker is enabled at boot. Routine
releases only switch the internal gateway route and leave this edge untouched.
After both certificates validate, set Environment `prod` → variable `APP_URL`
to `https://utas-studio.my.id`; subsequent releases must pass the public HTTPS
revision/HTML/JS/CSS probe too. Never use curl `--insecure` to validate the site.
If DNS is still propagating, prepare the edge but wait for valid public DNS and
certificate issuance before declaring HTTPS ready or enabling the public probe.

Implementation references: [Next standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output),
[Docker installation on AlmaLinux](https://docs.docker.com/engine/install/almalinux/),
[GitHub self-hosted runner requirements](https://docs.github.com/en/actions/reference/runners/self-hosted-runners).
