/** Restrict paid evaluation to the two dedicated local test PostgreSQL endpoints. */
export function isLocalEvaluationDatabase(url: URL): boolean {
  return url.protocol === 'postgresql:' && url.hostname === '127.0.0.1' &&
    ['54326', '15432'].includes(url.port) && url.pathname.endsWith('_test');
}
