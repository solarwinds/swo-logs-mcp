export type ErrorCode =
  | 'invalid_argument'
  | 'invalid_skip_token'
  | 'group_not_found'
  | 'response_too_large'
  | 'invalid_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'upstream_error'
  | 'timeout'
  | 'network_error'
  | 'cancelled'
  | 'internal_error';

export type ToolErrorOptions = {
  retryable?: boolean;
  fix?: string;
  traceId?: string;
  cause?: unknown;
};

type ToolErrorResult = {
  isError: true;
  content: [{ type: 'text'; text: string }];
};

const MAX_VALUE_LENGTH = 100;

export class ToolError extends Error {
  readonly code: ErrorCode;
  readonly retryable: boolean;
  readonly fix: string | undefined;
  readonly traceId: string | undefined;

  constructor(code: ErrorCode, message: string, options: ToolErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = 'ToolError';
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.fix = options.fix;
    this.traceId = options.traceId;
  }
}

export function truncate(text: string, cap: number): string {
  //@ verify
  //@ requires cap >= 1
  //@ ensures \result.length <= cap
  //@ ensures text.startsWith(\result)
  //@ ensures text.length <= cap ==> \result === text
  //@ ensures text.length > cap ==> \result.length >= cap - 1
  //@ ensures 0 < \result.length && \result.length < text.length ==> !(0xd800 <= text.charCodeAt(\result.length - 1) && text.charCodeAt(\result.length - 1) <= 0xdbff && 0xdc00 <= text.charCodeAt(\result.length) && text.charCodeAt(\result.length) <= 0xdfff)
  if (text.length <= cap) return text;
  const last = text.charCodeAt(cap - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? cap - 1 : cap);
}

function stringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return Array.isArray(value) ? 'array' : typeof value;
  }
}

export function quoteValue(value: unknown): string {
  const text = stringify(value);
  return text.length > MAX_VALUE_LENGTH ? `${truncate(text, MAX_VALUE_LENGTH)}…` : text;
}

export function invalidArgument(message: string, fix: string): ToolError {
  return new ToolError('invalid_argument', message, { fix });
}

export const SKIP_TOKEN_FIX =
  'pass skip_token exactly as returned by the previous search_logs result, or call search_logs without skip_token to start a new search.';

export function invalidSkipToken(): ToolError {
  return new ToolError('invalid_skip_token', 'skip_token is not valid.', { fix: SKIP_TOKEN_FIX });
}

export function toToolError(error: unknown): ToolError {
  if (error instanceof ToolError) return error;
  return new ToolError('internal_error', 'unexpected internal error.', { cause: error });
}

function redactEscaped(text: string, token: string, escaped: string): string {
  //@ verify
  //@ requires token.length > 0 && escaped.length > 0
  //@ ensures token.length >= 9 && !token.includes('[') && !token.includes(']') && escaped.length >= 9 && !escaped.includes('[') && !escaped.includes(']') ==> !\result.includes(token) && !\result.includes(escaped)
  //@ ensures token.length >= 9 && !token.includes('[') && !token.includes(']') && escaped.length >= 9 && !escaped.includes('[') && !escaped.includes(']') ==> redactEscaped(\result, token, escaped) === \result
  return text.split(token).join('[redacted]').split(escaped).join('[redacted]');
}

export function redact(text: string, token: string): string {
  if (token === '') return text;
  return redactEscaped(text, token, JSON.stringify(token).slice(1, -1));
}

export function toToolResult(toolName: string, error: unknown, token: string): ToolErrorResult {
  const { code, message, fix, retryable, traceId } = toToolError(error);
  const lines = [
    `${toolName} error (${code}): ${message}`,
    ...(fix !== undefined ? [`Fix: ${fix}`] : []),
    ...(retryable ? ['Retryable: yes, wait a few seconds.'] : []),
    ...(traceId !== undefined ? [`trace_id: ${traceId}`] : []),
  ];
  return { isError: true, content: [{ type: 'text', text: redact(lines.join('\n'), token) }] };
}
