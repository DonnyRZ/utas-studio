import { expect, it } from 'vitest';
import { providerTrace } from '../../scripts/eval-style/provider-trace';

it('retains actual synthesis citations and input for diagnosing a rejected blueprint', () => {
  const record = providerTrace({ model: 'gpt-6-luna', input: JSON.stringify({ sources: [{ id: 1, text: 'Teks asli.' }] }),
    text: { format: { name: 'synthesize_blueprint' } } }, { id: 'resp-test', status: 'completed', output: [{ type: 'message',
      content: [{ type: 'output_text', text: JSON.stringify({ profiles: [{ rules: [{ evidence: [{ id: 1, quote: 'Kutipan keliru.' }] }] }] }) }] }],
    usage: { input_tokens: 10, output_tokens: 20, input_tokens_details: { cached_tokens: 3 } } }, 200) as Record<string, unknown>;
  expect(record.schemaName).toBe('synthesize_blueprint');
  expect(record.input).toEqual({ sources: [{ id: 1, text: 'Teks asli.' }] });
  expect(record.output).toEqual([{ profiles: [{ rules: [{ evidence: [{ id: 1, quote: 'Kutipan keliru.' }] }] }] }]);
  expect(record.usage).toMatchObject({ inputTokens: 10, outputTokens: 20, cachedInputTokens: 3 });
});
it('does not capture request headers, environment, response errors, or unknown output items', () => {
  const text = JSON.stringify(providerTrace({ input: '{}', headers: { Authorization: 'do-not-log' }, env: { SECRET: 'hidden-env' } },
    { error: { message: 'raw-sensitive-error' }, other: 'unknown-response-data', output: [{ type: 'function_call', arguments: 'unknown-tool-data' }] }, 400));
  for (const secret of ['do-not-log', 'hidden-env', 'raw-sensitive-error', 'unknown-response-data', 'unknown-tool-data', 'Authorization']) expect(text).not.toContain(secret);
});
it('redacts the exact API key recursively even inside parsed inputs and model output', () => {
  const key = 'sk-test-private-value';
  const text = JSON.stringify(providerTrace({ input: JSON.stringify({ nested: ['prefix ' + key], [key]: 'key-property' }) },
    { id: key, output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ quote: key }) }] }] }, 200, key));
  expect(text).not.toContain(key);
  expect(text).toContain('[REDACTED]');
});
