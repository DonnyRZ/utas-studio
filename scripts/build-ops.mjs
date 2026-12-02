import { build } from 'esbuild';

await build({
  entryPoints: { worker: 'src/server/jobs/worker.ts', migrate: 'src/server/db/migrate.ts',
    'cancel-rollback': 'src/server/jobs/cancel-rollback.ts' },
  outdir: 'build/ops', outExtension: { '.js': '.mjs' },
  bundle: true, platform: 'node', target: 'node24', format: 'esm', packages: 'external',
});
