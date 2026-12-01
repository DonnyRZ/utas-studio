# Utas Studio deployment

- Production only: topic branch → PR into `main`. There is no `develop` or staging environment.
- Do not push directly to `main`. Native auto-merge uses merge commits and waits for `checks` and `branch-policy`; never use an admin bypass.
- GitHub-hosted runners run tests, PostgreSQL integration, typecheck/build and container smoke. Build the runtime/image once and publish the exact tested image.
- The VPS runner is repository-specific, runs as `utas-deploy`, and only deploys verified merge commits. Never run PR/fork code, npm installation, build, Playwright or paid AI tests on it.
- Preserve the blue-green web/worker rollout, backup before migration, health checks, immutable assets for active/rollback versions and scoped cleanup. Never prune global Docker volumes or images.
- Secrets belong in private VPS files owned by `utas-deploy`, mode 0600. Never commit or print API keys, database passwords or GitHub tokens.
- Public ingress is the independent HTTPS edge for `utas-studio.my.id` and `www.utas-studio.my.id`. Keep the blue-green gateway, app slots and database on loopback. Routine app deployments must not recreate the HTTPS edge or remove its persistent certificate storage.
- See [deployment operations](docs/deployment.md). Run relevant unit/integration and deployment tests when changing release behavior. Do not add UI/browser workflows or browser work to deployment jobs.

## Current draft-generation scope

- Generate creative Threads posts from the user's request. Reference-style application is deferred for a separate owner discussion.
- Do not prescribe writing formulas, subject/action patterns, opening classes or quotas, required humor/punchlines, mandatory endings, or emoji/style rubrics in the generation path.
- Check substantive relevance against the user's request using actual quoted evidence. Do not turn relevance review into a style test.
- Keep technical validity and retry failed content while retaining accepted drafts. Similar opening syntax alone is not a rejection rule.
- The owner explicitly prohibits colons (`:`), semicolons (`;`), and em dashes (`—`) in draft text. Instruct the writer and retry violations before saving; do not impose any additional writing formula.
- Each batch has a persisted target of 1–25 drafts, selected by the user. Legacy batches and requests without a count default to 25. Completion and replacement must preserve that target.
- The owner required a fresh 25-topic × 25-draft real-OpenAI evaluation after correcting the earlier constrained approach. Earlier constrained runs cannot count. Use the fresh `utas_free625_test` database and `test-results/free-draft-quality` reports; no PR until 625/625 new drafts pass and repository checks pass.
