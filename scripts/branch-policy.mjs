import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const topic = /^(feat|fix|refactor|perf|test|docs|chore|build|ci|security)\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function validPullRequest(pr, repository) {
  return pr.base?.ref === 'main' && pr.head?.repo?.full_name === repository
    && typeof pr.head?.ref === 'string' && pr.head.ref.length <= 100 && topic.test(pr.head.ref);
}
export function validRelease(prs, repository, sha) {
  return /^[a-f0-9]{40}$/.test(sha ?? '') && prs.some(pr => pr.merged_at
    && pr.merge_commit_sha === sha && validPullRequest(pr, repository));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const repository = process.env.GITHUB_REPOSITORY;
  const valid = process.argv[2] === 'release'
    ? validRelease(data, repository, process.env.RELEASE_SHA)
    : validPullRequest(data.pull_request, repository);
  if (!valid) { console.error('Only same-repository topic PRs merged into main may release.'); process.exitCode = 1; }
}
