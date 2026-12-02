type ObjectValue = Record<string, unknown>;
const object = (value: unknown): ObjectValue => value && typeof value === 'object' && !Array.isArray(value) ? value as ObjectValue : {};
const numeric = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;
function parsed(value: unknown) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value) as unknown; } catch { return value; }
}

/** Capture only evaluation data; never serialize headers, environment, or raw errors. */
export function providerTrace(request: unknown, response: unknown, httpStatus: number, apiKey?: string) {
  const input = object(request), result = object(response);
  const format = object(object(input.text).format), usage = object(result.usage);
  const output = Array.isArray(result.output) ? result.output.flatMap(item => {
    const message = object(item);
    if (message.type !== 'message' || !Array.isArray(message.content)) return [];
    return message.content.flatMap(part => {
      const content = object(part);
      return content.type === 'output_text' && typeof content.text === 'string' ? [parsed(content.text)] : [];
    });
  }) : [];
  const record = { utc: new Date().toISOString(), schemaName: typeof format.name === 'string' ? format.name : 'embeddings',
    httpStatus, status: typeof result.status === 'string' ? result.status : undefined,
    responseId: typeof result.id === 'string' ? result.id : undefined,
    model: typeof result.model === 'string' ? result.model : typeof input.model === 'string' ? input.model : undefined,
    input: parsed(input.input), output,
    usage: { inputTokens: numeric(usage.input_tokens ?? usage.prompt_tokens), outputTokens: numeric(usage.output_tokens),
      cachedInputTokens: numeric(object(usage.input_tokens_details).cached_tokens),
      reasoningTokens: numeric(object(usage.output_tokens_details).reasoning_tokens) },
  };
  function redact(value: unknown): unknown {
    if (typeof value === 'string') return apiKey ? value.split(apiKey).join('[REDACTED]') : value;
    if (Array.isArray(value)) return value.map(redact);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [redact(key) as string, redact(item)]));
    return value;
  }
  return redact(record);
}
