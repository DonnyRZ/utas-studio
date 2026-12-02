import { expect, it } from 'vitest';
import { isLocalEvaluationDatabase } from '../../scripts/eval-style/database';

it.each(['54326', '15432'])('accepts only the dedicated loopback test endpoint on port %s', port => {
  expect(isLocalEvaluationDatabase(new URL(`postgresql://127.0.0.1:${port}/utas_style_example_test`))).toBe(true);
});

it.each([
  'postgresql://127.0.0.1:5432/utas_test',
  'postgresql://127.0.0.1:15433/utas_test',
  'postgresql://192.0.2.1:15432/utas_test',
  'postgresql://localhost:15432/utas_test',
  'postgresql://[::1]:15432/utas_test',
  'postgresql://127.0.0.1:15432/utas_prod',
  'postgresql://127.0.0.1:54326/utas',
  'https://127.0.0.1:15432/utas_test',
])('rejects endpoints outside the explicit isolated test allowlist (%s)', endpoint => {
  expect(isLocalEvaluationDatabase(new URL(endpoint))).toBe(false);
});
