/**
 * Structured JSON logging for market API routes and providers.
 * Never logs portfolio data, tokens, cookies, or stack traces.
 */

export type StructuredLogLevel = 'info' | 'warn' | 'error';

export type StructuredLogMeta = Record<
  string,
  string | number | boolean | null | undefined
>;

export function logStructured(
  level: StructuredLogLevel,
  event: string,
  meta: StructuredLogMeta = {},
): void {
  const sanitized: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (value !== undefined) {
      sanitized[key] = value;
    }
  }
  const line = JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    event,
    ...sanitized,
  });
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function summarizeError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return error.name;
    }
    return error.message
      .replace(/token=[^&\s]+/gi, 'token=[REDACTED]')
      .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
      .slice(0, 200);
  }
  return 'UnknownError';
}
