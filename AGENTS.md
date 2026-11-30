# Utas Studio deployment

- Production only: topic branch → PR into `main`. There is no `develop` or staging environment.
- Do not push directly to `main`. Native auto-merge uses merge commits and waits for `checks` and `branch-policy`; never use an admin bypass.
- GitHub-hosted runners run tests, PostgreSQL integration, typecheck/build and container smoke. Build the runtime/image once and publish the exact tested image.
- The VPS runner is repository-specific, runs as `utas-deploy`, and only deploys verified merge commits. Never run PR/fork code, npm installation, build, Playwright or paid AI tests on it.
- Preserve the blue-green web/worker rollout, backup before migration, health checks, immutable assets for active/rollback versions and scoped cleanup. Never prune global Docker volumes or images.
- Secrets belong in private VPS files owned by `utas-deploy`, mode 0600. Never commit or print API keys, database passwords or GitHub tokens.
- Public ingress is the independent HTTPS edge for `utas-studio.my.id` and `www.utas-studio.my.id`. Keep the blue-green gateway, app slots and database on loopback. Routine app deployments must not recreate the HTTPS edge or remove its persistent certificate storage.
- See [deployment operations](docs/deployment.md). Run relevant unit/integration and deployment tests when changing release behavior. Do not add UI/browser workflows or browser work to deployment jobs.
