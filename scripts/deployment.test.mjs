import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readlinkSync, chmodSync, rmSync, existsSync, symlinkSync, cpSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { validPullRequest, validRelease } from './branch-policy.mjs';

const repository = 'DonnyRZ/utas-studio';
const sha = 'a'.repeat(40), old = 'b'.repeat(40);
const linux = (name, fn) => test(name, { skip: process.platform !== 'linux' }, fn);
const write = (path, text, mode = 0o600) => writeFileSync(path, text, { mode });
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'utas-deploy-test-'));
  mkdirSync(join(root, 'shared'));
  for (const name of ['api.env', 'migrate.env', 'postgres.env']) write(join(root, 'shared', name), '# private fixture\n');
  write(join(root, 'shared/compose.env'), 'GATEWAY_PORT=17431\nBLUE_PORT=17432\nGREEN_PORT=17433\nDATABASE_PORT=15432\n');
  return root;
}

linux('Compose renders valid mount paths for gateway and application', () => {
  const root = fixture();
  try {
    const env={...process.env, RUNTIME_ENV_FILE:join(root,'shared/api.env'), POSTGRES_ENV_FILE:join(root,'shared/postgres.env'),
      APP_IMAGE:`ghcr.io/donnyrz/utas-studio:prod-sha-${sha}-1-1`, RELEASE_SHA:sha, APP_PORT:'17432',
      GATEWAY_DIR:join(root,'gateway'), DEPLOY_UID:String(process.getuid()), DEPLOY_GID:String(process.getgid()), DATABASE_PORT:'15432',
      HTTPS_CONFIG_DIR:join(root,'https'),HTTPS_DATA_DIR:join(root,'https-state')};
    for(const file of ['compose.yaml','gateway.compose.yaml','database.compose.yaml','https.compose.yaml']){
      const result=spawnSync('docker',['compose','-p','utas-render','-f',`infra/deploy/${file}`,'config','--format','json'],{env,encoding:'utf8'});
      assert.equal(result.status,0,result.stderr);
      const config=JSON.parse(result.stdout);
      for(const service of Object.values(config.services)){
        for(const mount of service.tmpfs??[])assert.ok(mount.startsWith('/'),`Invalid tmpfs: ${mount}`);
        for(const port of service.ports??[])assert.equal(port.host_ip,'127.0.0.1');
      }
      if(file==='gateway.compose.yaml'){
        assert.deepEqual(config.services.gateway.tmpfs,['/tmp:rw,noexec,nosuid,size=16m']);
        assert.deepEqual(config.services.gateway.cap_add,['NET_BIND_SERVICE']);
        assert.deepEqual(config.services.gateway.cap_drop,['ALL']);
      }
      if(file==='https.compose.yaml'){
        const edge=config.services.https;
        assert.equal(edge.user,`${process.getuid()}:${process.getgid()}`);
        assert.equal(edge.restart,'unless-stopped');
        assert.equal(edge.network_mode,'host');
        for(const target of ['/data','/config'])assert.ok(edge.volumes.some(v=>v.target===target&&!v.read_only));
        assert.ok(edge.volumes.some(v=>v.target==='/etc/caddy/Caddyfile'&&v.read_only));
      }
    }
  } finally { rmSync(root,{recursive:true,force:true}); }
});

test('only same-repository topic PRs enter main', () => {
  const pr = { base: { ref: 'main' }, head: { ref: 'ci/production-deployment', repo: { full_name: repository } } };
  assert.ok(validPullRequest(pr, repository));
  assert.ok(!validPullRequest({ ...pr, base: { ref: 'develop' } }, repository));
  assert.ok(!validPullRequest({ ...pr, head: { ...pr.head, repo: { full_name: 'external/fork' } } }, repository));
  assert.ok(!validPullRequest({ ...pr, head: { ...pr.head, ref: 'main' } }, repository));
});

for (const scenario of ['local-cache', 'artifact-cache', 'registry', 'bad-artifact', 'bad-archive']) linux(`publisher verifies image before deployment: ${scenario}`, () => {
  const root = fixture(); const bin = join(root, 'bin'); mkdirSync(bin);
  const imageId = 'sha256:' + 'c'.repeat(64); const log = join(root, 'commands');
  cpSync('infra/deploy', join(root, 'infra/deploy'), { recursive: true });
  if (scenario === 'local-cache') write(join(root, 'image-id'), imageId);
  const archive = gzipSync('fixture image archive');
  const checksum = createHash('sha256').update(archive).digest('hex');
  if (scenario.includes('artifact') || scenario === 'bad-archive') {
    for (let i=0;i<5;i++) write(join(root, `release-image-${i}.part`), archive.subarray(Math.floor(i*archive.length/5), Math.floor((i+1)*archive.length/5)));
    if (scenario === 'bad-archive') write(join(root, 'release-image-2.part'), 'corrupt');
  }
  write(join(bin, 'gh'), '#!/bin/bash\nprintf "%s\\n" "$RELEASE_SHA"\n', 0o700);
  write(join(bin, 'bash'), '#!/bin/bash\necho deploy >> "$LOG"\n', 0o700);
  write(join(bin, 'docker'), `#!/bin/bash
echo "$1" >> "$LOG"
case "$1" in
 image) [[ -f "$UTAS_DEPLOY_ROOT/image-id" ]] || exit 1; cat "$UTAS_DEPLOY_ROOT/image-id";;
 load) cat >/dev/null; if [[ "$SCENARIO" == bad-artifact ]]; then echo wrong > "$UTAS_DEPLOY_ROOT/image-id"; else echo "$EXPECTED_IMAGE_ID" > "$UTAS_DEPLOY_ROOT/image-id"; fi;;
 login) cat >/dev/null;;
 pull) echo "$EXPECTED_IMAGE_ID" > "$UTAS_DEPLOY_ROOT/image-id";;
esac
`, 0o700);
  try {
    const result = spawnSync('/bin/bash', [resolve('infra/deploy/publish.sh')], { cwd: root, encoding: 'utf8', env: {
      ...process.env, PATH: bin + ':' + process.env.PATH, UTAS_DEPLOY_ROOT: root, RUNNER_TEMP: root,
      SCENARIO: scenario, LOG: log, EXPECTED_IMAGE_ID: imageId, RELEASE_SHA: sha, GITHUB_SHA: sha,
      EXPECTED_ARCHIVE_SHA256: checksum,
      APP_IMAGE: `ghcr.io/donnyrz/utas-studio:prod-sha-${sha}-3-1`, GITHUB_REPOSITORY: repository,
      GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'push', GH_TOKEN: 'fixture', GITHUB_ACTOR: 'fixture',
    } });
    assert.equal(result.status, scenario === 'bad-artifact' ? 65 : scenario === 'bad-archive' ? 1 : 0, result.stderr);
    const commands = readFileSync(log, 'utf8').split('\n');
    assert.equal(commands.includes('deploy'), !['bad-artifact','bad-archive'].includes(scenario));
    assert.equal(commands.includes('pull'), scenario === 'registry');
    assert.equal(commands.includes('load'), scenario.includes('artifact'));
    assert.equal(existsSync(join(root,'release-image.tar.gz')),false);
    for(let i=0;i<5;i++)assert.equal(existsSync(join(root,`release-image-${i}.part`)),false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

for(const invalid of [false,true])linux(`image cleanup protects active, rollback, container-used and foreign images: invalid marker=${invalid}`,()=>{
  const root=fixture(),bin=join(root,'bin');mkdirSync(bin);
  const tag=n=>`ghcr.io/donnyrz/utas-studio:prod-sha-${String(n).repeat(40)}-1-1`;
  write(join(root,'active-image'),invalid?'untrusted/image:latest':tag(1));
  write(join(root,'rollback-image'),tag(2));
  const log=join(root,'removed');write(log,'');
  write(join(bin,'docker'),`#!/bin/bash
case "$1 $2" in
 'ps -aq') echo container;;
 'inspect --format') echo sha256:used;;
 'image ls') printf '%s\\n' ${[1,2,3,4,5].map(tag).join(' ')};;
 'image inspect')
   if [[ "$*" == *'{{.Id}}'* ]]; then
     if [[ "$3" == *'${String(4).repeat(40)}'* ]]; then echo sha256:used; else echo sha256:unused; fi
   elif [[ "$3" == *'${String(5).repeat(40)}'* ]]; then echo https://github.com/other/repository
   else echo https://github.com/DonnyRZ/utas-studio; fi;;
 'image rm') echo "$3" >> "$LOG";;
 *) exit 91;;
esac
`,0o700);
  try{
    const result=spawnSync('/bin/bash',['infra/deploy/cleanup.sh'],{encoding:'utf8',env:{...process.env,PATH:bin+':'+process.env.PATH,UTAS_DEPLOY_ROOT:root,LOG:log}});
    assert.equal(result.status,invalid?65:0,result.stderr);
    assert.deepEqual(readFileSync(log,'utf8').trim().split('\n').filter(Boolean),invalid?[]:[tag(3)]);
  }finally{rmSync(root,{recursive:true,force:true});}
});
test('direct pushes, unmerged PRs and mismatched commits cannot release', () => {
  const pr = { base: { ref: 'main' }, head: { ref: 'fix/example', repo: { full_name: repository } }, merged_at: 'now', merge_commit_sha: sha };
  assert.ok(validRelease([pr], repository, sha));
  assert.ok(!validRelease([], repository, sha));
  assert.ok(!validRelease([{ ...pr, merged_at: null }], repository, sha));
  assert.ok(!validRelease([pr], repository, old));
});
for (const scenario of ['good', 'duplicate', 'shell', 'public', 'collision']) linux(`private config: ${scenario}`, () => {
  const root = fixture();
  try {
    const path = join(root, 'shared/compose.env');
    if (scenario === 'duplicate') write(path, readFileSync(path) + 'BLUE_PORT=17434\n');
    if (scenario === 'shell') write(path, readFileSync(path) + 'EXTRA=$(touch bad)\n');
    if (scenario === 'public') chmodSync(join(root, 'shared/api.env'), 0o644);
    if (scenario === 'collision') write(path, readFileSync(path, 'utf8').replace('17433', '17432'));
    const result = spawnSync('/bin/bash', ['-euc', 'source infra/deploy/config.sh; printf "%s" "$GATEWAY_PORT"'], { encoding: 'utf8', env: { ...process.env, UTAS_DEPLOY_ROOT: root } });
    assert.equal(result.status, scenario === 'good' ? 0 : 78, result.stderr);
    if (scenario === 'good') assert.equal(result.stdout, '17431');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
for (const scenario of ['good', 'missing-manifest', 'symlink', 'collision']) linux(`immutable assets: ${scenario}`, () => {
  const root = fixture(); const source = join(root, 'source');
  mkdirSync(source); write(join(source, 'shared.js'), 'shared');
  const run = (...args) => spawnSync('python3', ['infra/deploy/assets.py', ...args], { encoding: 'utf8' });
  try {
    assert.equal(run('record', root, old, source).status, 0);
    write(join(root, 'active-commit'), old); write(join(root, 'rollback-commit'), sha);
    write(join(source, 'new.css'), 'new');
    assert.equal(run('record', root, sha, source).status, 0);
    const assets = join(root, 'gateway/assets/_next/static'); write(join(assets, 'unused.js'), 'obsolete');
    if (scenario === 'missing-manifest') rmSync(join(root, 'assets-manifests', sha + '.json'));
    if (scenario === 'symlink') symlinkSync(join(root, 'shared/api.env'), join(assets, 'link'));
    if (scenario === 'collision') {
      write(join(source, 'shared.js'), 'different');
      assert.notEqual(run('record', root, sha, source).status, 0);
      assert.equal(readFileSync(join(assets, 'shared.js'), 'utf8'), 'shared');
    } else {
      assert.equal(run('cleanup', root).status === 0, scenario === 'good');
      assert.equal(existsSync(join(assets, 'unused.js')), scenario !== 'good');
      assert.ok(existsSync(join(assets, 'shared.js')) && existsSync(join(assets, 'new.css')));
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
for (const scenario of ['good', 'bad-health', 'empty-js', 'foreign-asset']) linux(`HTTP probe: ${scenario}`, async () => {
  const server = createServer((req, res) => {
    if (req.url === '/api/health') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ status: scenario === 'bad-health' ? 'unavailable' : 'ok', revision: sha })); }
    else if (req.url === '/') { res.setHeader('Content-Type', 'text/html'); res.end(`<!doctype html><link href="/_next/static/main.css" rel="stylesheet"><script src="${scenario === 'foreign-asset' ? 'https://example.org' : ''}/_next/static/main.js"></script>`); }
    else { res.setHeader('Content-Type', req.url.endsWith('.css') ? 'text/css' : 'text/javascript'); res.end(scenario === 'empty-js' && req.url.endsWith('.js') ? '' : 'body'); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const child = spawn('python3', ['infra/deploy/probe.py', `http://127.0.0.1:${server.address().port}`, sha], { stdio: 'ignore' });
    const code = await new Promise(r => child.once('exit', r));
    assert.equal(code === 0, scenario === 'good');
  } finally { await new Promise(r => server.close(r)); }
});

for (const scenario of ['success', 'migration-failure', 'candidate-failure', 'public-failure', 'marker-failure', 'database-config-change', 'gateway-failure', 'busy', 'worker-drain-failure', 'candidate-stop-failure', 'rollback-cancel-failure', 'worker-resume-failure', 'missing-queue-protocol', 'legacy-queue-protocol']) linux(`rollout preserves traffic: ${scenario}`, () => {
  const root = fixture(); const bin = join(root, 'bin'); mkdirSync(bin);
  const log = join(root, 'commands'); const ops = resolve('infra/deploy');
  mkdirSync(join(root, 'gateway/routes/green'), { recursive: true });
  symlinkSync('routes/green', join(root, 'gateway/current'));
  write(join(root, 'active-slot'), 'green'); write(join(root, 'active-commit'), old);
  write(join(root, 'active-image'), `ghcr.io/donnyrz/utas-studio:prod-sha-${old}-1-1`);
  write(join(root, 'old-worker-running'), 'running');
  if (scenario === 'database-config-change') {
    mkdirSync(join(root,'infrastructure')); write(join(root,'infrastructure/database.compose.yaml'),'different database configuration');
  }
  write(join(bin, 'docker'), `#!/bin/bash
printf '%s\\n' "$*" >> "$LOG"
case "$1" in
 image)
  if [[ "$2" == inspect ]]; then
   case "$*" in
    *queue-protocol*) case "$SCENARIO" in missing-queue-protocol) echo '<no value>';; legacy-queue-protocol) echo 1;; *) echo 2;; esac;;
    *revision*) echo "$RELEASE_SHA";; *source*) echo https://github.com/DonnyRZ/utas-studio;; *) echo "$EXPECTED_IMAGE_ID";;
   esac
  fi;;
 ps) [[ "$SCENARIO" != busy || "$*" != *label=com.docker.compose.project=utas-prod-blue* ]] || echo occupied;;
 compose)
  if [[ "$*" == *utas-prod-green* && "$*" == *' stop --timeout 330 worker' ]]; then
   [[ "$SCENARIO" != worker-drain-failure ]] || exit 1
   rm -f "$UTAS_DEPLOY_ROOT/old-worker-running"
  fi
  if [[ "$*" == *utas-prod-blue* && "$*" == *' up -d --no-build --wait --wait-timeout 120'* ]]; then
   [[ ! -f "$UTAS_DEPLOY_ROOT/old-worker-running" ]] || { echo 'Old and candidate workers would overlap' >&2; exit 97; }
   touch "$UTAS_DEPLOY_ROOT/candidate-running"
  fi
  if [[ "$*" == *utas-prod-blue* && "$*" == *' stop --timeout 330' ]]; then
   [[ "$SCENARIO" != candidate-stop-failure ]] || exit 1
   rm -f "$UTAS_DEPLOY_ROOT/candidate-running"
  fi
  if [[ "$*" == *utas-prod-green* && "$*" == *' start worker' ]]; then
   [[ ! -f "$UTAS_DEPLOY_ROOT/candidate-running" && ! -f "$UTAS_DEPLOY_ROOT/pending-style-job" ]] || { echo 'Unsafe old-worker restart' >&2; exit 96; }
   [[ "$SCENARIO" != worker-resume-failure ]] || exit 1
   touch "$UTAS_DEPLOY_ROOT/old-worker-running"
  fi
  [[ "$SCENARIO" != candidate-failure || "$*" != *' up -d --no-build --wait --wait-timeout 120'* || "$*" == *database.compose.yaml* ]] || exit 1
  [[ "$*" != *' ps -q web'* ]] || echo candidate;;
 exec) [[ "$*" != *pg_dump* ]] || echo fake-dump;;
 run)
  if [[ "$*" == *ops/cancel-rollback.mjs* ]]; then
   [[ "$SCENARIO" != rollback-cancel-failure ]] || exit 1
   rm -f "$UTAS_DEPLOY_ROOT/pending-style-job"
  else [[ "$SCENARIO" != migration-failure ]] || exit 1; fi;;
 cp) for target in "$@"; do :; done; mkdir -p "$target"; echo 'asset' > "$target/chunk.js";;
esac
exit 0
`, 0o700);
  write(join(bin, 'python3'), `#!/bin/bash
if [[ "$1" == */bootstrap-db.py ]]; then exit 0; fi
if [[ "$1" == */probe.py ]]; then
 if [[ "$2" == https://* && ( "$SCENARIO" == public-failure || "$SCENARIO" == candidate-stop-failure || "$SCENARIO" == rollback-cancel-failure || "$SCENARIO" == worker-resume-failure ) ]]; then
  touch "$UTAS_DEPLOY_ROOT/pending-style-job"
  exit 1
 fi
 exit 0
fi
exec /usr/bin/python3 "$@"
`, 0o700);
  write(join(bin, 'mv'), `#!/bin/bash
for destination in "$@"; do :; done
if [[ "$SCENARIO" == marker-failure && "$destination" == "$UTAS_DEPLOY_ROOT/active-slot" && ! -f "$UTAS_DEPLOY_ROOT/marker-failed-once" ]]; then
 touch "$UTAS_DEPLOY_ROOT/marker-failed-once"
 exit 1
fi
exec /usr/bin/mv "$@"
`, 0o700);
  write(join(bin,'curl'),'#!/bin/bash\n[[ "$SCENARIO" != gateway-failure ]]\n',0o700);
  write(join(bin,'sleep'),'#!/bin/bash\nexit 0\n',0o700);
  try {
    const result = spawnSync('/bin/bash', [join(ops, 'deploy.sh')], { encoding: 'utf8', env: { ...process.env,
      PATH: bin + ':' + process.env.PATH, UTAS_DEPLOY_ROOT: root, SCENARIO: scenario, LOG: log,
      APP_IMAGE: `ghcr.io/donnyrz/utas-studio:prod-sha-${sha}-2-1`, RELEASE_SHA: sha,
      EXPECTED_IMAGE_ID: 'sha256:' + 'c'.repeat(64), PUBLIC_APP_URL: 'https://app.example.invalid' } });
    assert.equal(result.status === 0, scenario === 'success', result.stderr);
    assert.equal(readFileSync(join(root, 'active-commit'), 'utf8').trim(), scenario === 'success' ? sha : old);
    assert.equal(readlinkSync(join(root, 'gateway/current')), scenario === 'success' ? 'routes/blue' : 'routes/green');
    if (scenario !== 'success') {
      assert.equal(readFileSync(join(root, 'active-image'), 'utf8'), `ghcr.io/donnyrz/utas-studio:prod-sha-${old}-1-1`);
      assert.equal(existsSync(join(root, 'rollback-image')), false);
      assert.equal(existsSync(join(root, 'rollback-commit')), false);
      assert.equal(existsSync(join(root, 'active-slot.next')), false);
    }
    const commands=readFileSync(log,'utf8').split('\n').filter(Boolean);
    if(['missing-queue-protocol','legacy-queue-protocol'].includes(scenario)){
      assert.equal(result.status,78,'Incompatible image requires explicit maintenance');
      assert.match(result.stderr,/pre-style rollback requires planned maintenance/);
      assert.ok(commands.every(line=>line.startsWith('image inspect ')),'Protocol rejection must only inspect image metadata');
      assert.equal(existsSync(join(root,'deploy.lock')),false,'Reject before creating even the deployment lock');
      assert.equal(existsSync(join(root,'infrastructure')),false,'No database or backup setup');
      assert.equal(existsSync(join(root,'backups')),false,'No backup mutation');
    }
    const oldStop=commands.findIndex(line=>line.includes('utas-prod-green')&&line.endsWith(' stop --timeout 330 worker'));
    const candidateStart=commands.findIndex(line=>line.includes('utas-prod-blue')&&line.includes(' up -d --no-build --wait'));
    const oldStart=commands.findIndex(line=>line.includes('utas-prod-green')&&line.endsWith(' start worker'));
    const settle=commands.findIndex(line=>line.includes('ops/cancel-rollback.mjs'));
    if(candidateStart!==-1)assert.ok(oldStop!==-1&&oldStop<candidateStart,'Old worker must drain before candidate can consume');
    if(oldStart!==-1&&candidateStart!==-1){
      const candidateStop=commands.findIndex(line=>line.includes('utas-prod-blue')&&line.endsWith(' stop --timeout 330'));
      assert.ok(candidateStop>candidateStart,'Candidate stop follows its startup');
      assert.ok(candidateStop<settle&&settle<oldStart,'Rollback must stop candidate and settle jobs before old-worker restart');
    }
    const preserveStopped=['success','candidate-stop-failure','rollback-cancel-failure','worker-resume-failure'].includes(scenario);
    assert.equal(existsSync(join(root,'old-worker-running')),!preserveStopped,'Worker must resume on safe rollback and remain stopped on unsafe rollback');
    if(scenario==='worker-drain-failure')assert.equal(candidateStart,-1,'Failed drain must not start a candidate');
    if(['candidate-stop-failure','rollback-cancel-failure'].includes(scenario))assert.equal(oldStart,-1,'Unsafe cleanup must not resume old consumer');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
