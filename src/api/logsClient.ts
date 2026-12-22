import { setTimeout as delay } from 'node:timers/promises';
import { ZodError } from 'zod';
import type { Config } from '../config.js';
import { quoteValue, redact, ToolError, truncate } from '../core/errors.js';
import { createLogger, type LogFields, type Logger } from '../logger.js';
import { VERSION } from '../version.js';
import {
  entitiesResponseSchema,
  logsResponseSchema,
  parseEntitiesNextPage,
  parseNextPage,
  velocityResponseSchema,
  type ApiEntity,
  type ApiEvent,
  type EntityType,
  type ParsedNextPage,
} from './schema.js';

export type VelocityRequest = {
  filter: string;
  startTime: string;
  endTime: string;
  group?: string;
  entityId?: string;
};

export type LogsRequest = VelocityRequest & {
  direction: 'backward' | 'forward';
  pageSize: number;
  skipToken?: string;
};

export type VelocityBucket = { time: string; count: number };

export type Velocity = {
  countedFrom: string;
  bucketSeconds: number;
  total: number;
  buckets: VelocityBucket[];
};

export type LogsPage = { events: ApiEvent[]; nextPage: ParsedNextPage | null; traceId?: string };

export type EntitiesRequest = {
  type: EntityType;
  name?: string;
  pageSize: number;
  skipToken?: string;
};

export type EntitiesPage = { entities: ApiEntity[]; skipToken: string | null };

export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export type LogsClientDeps = {
  fetch?: typeof fetch;
  now?: () => Date;
  sleep?: Sleep;
  logger?: Logger;
  timeoutMs?: number;
};

export type LogsClient = {
  search(request: LogsRequest, signal?: AbortSignal): Promise<LogsPage>;
  velocity(request: VelocityRequest, signal?: AbortSignal): Promise<Velocity>;
  listEntities(request: EntitiesRequest, signal?: AbortSignal): Promise<EntitiesPage>;
};

type Endpoint<T> = {
  path: string;
  url: string;
  read: (body: unknown, traceId: string | undefined) => T;
  logFields: (result: T) => LogFields;
  mapError: (status: number, text: string, traceId: string | undefined) => ToolError;
  timeoutFix: string;
};

type Attempt<T> = { result: T } | { error: ToolError; retryAfterMs?: number };

const TIMEOUT_MS = 30_000;
const DEFAULT_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 5000;
const RETRYABLE_STATUSES = [429, 502, 503, 504];
const MAX_API_TEXT_LENGTH = 500;

const defaultSleep: Sleep = async (ms, signal) => {
  await delay(ms, undefined, { signal });
};

function buildFilterUrl(baseUrl: string, path: string, request: VelocityRequest): URL {
  const url = new URL(`${baseUrl}${path}`);
  if (request.filter !== '') url.searchParams.set('filter', request.filter);
  url.searchParams.set('startTime', request.startTime);
  url.searchParams.set('endTime', request.endTime);
  if (request.entityId !== undefined) url.searchParams.set('entityId', request.entityId);
  else if (request.group !== undefined) url.searchParams.set('group', request.group);
  return url;
}

function buildLogsUrl(baseUrl: string, request: LogsRequest): string {
  const url = buildFilterUrl(baseUrl, '/v1/logs', request);
  url.searchParams.set('direction', request.direction);
  url.searchParams.set('pageSize', String(request.pageSize));
  if (request.skipToken !== undefined) url.searchParams.set('skipToken', request.skipToken);
  return url.href;
}

function buildEntitiesUrl(baseUrl: string, request: EntitiesRequest): string {
  const url = new URL(`${baseUrl}/v1/entities`);
  url.searchParams.set('type', request.type);
  if (request.name !== undefined) url.searchParams.set('name', request.name);
  url.searchParams.set('pageSize', String(request.pageSize));
  if (request.skipToken !== undefined) url.searchParams.set('skipToken', request.skipToken);
  return url.href;
}

function parseRetryAfter(header: string | null, now: Date): number {
  const value = header?.trim() ?? '';
  let ms = Number.NaN;
  if (/^\d+(\.\d+)?$/.test(value)) ms = Number(value) * 1000;
  else if (value !== '') ms = Date.parse(value) - now.getTime();
  if (Number.isNaN(ms)) return DEFAULT_RETRY_DELAY_MS;
  return Math.min(MAX_RETRY_DELAY_MS, Math.max(0, ms));
}

function cleanApiText(value: unknown, token: string): string | undefined {
  if (typeof value !== 'string') return undefined;
  const line = redact(value, token)
    .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
    .trim();
  return line === '' ? undefined : truncate(line, MAX_API_TEXT_LENGTH);
}

function parseErrorBody(text: string, token: string): { message?: string; target?: string } {
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body !== 'object' || body === null) return {};
    const fields = body as Record<string, unknown>;
    const message = cleanApiText(fields.message, token);
    const target = cleanApiText(fields.target, token);
    return { ...(message !== undefined && { message }), ...(target !== undefined && { target }) };
  } catch {
    return {};
  }
}

const REPEATED_SKIP_TOKEN = 'repeated_skip_token';
const TOO_MANY_ENTITIES = 'too_many_entities';
const NOT_FIXABLE = 'this cannot be fixed by changing the arguments. Tell the user';
const pagingFix = (pageSize: number) =>
  `call again with the same skip_token and a lower limit. Example: {"skip_token":"<same skip_token>","limit":${Math.max(1, Math.floor(pageSize / 2))}}`;
const MAX_LOGGED_ISSUES = 5;

function invalidBodyReason(cause: unknown): string {
  if (cause instanceof SyntaxError) return 'json_syntax';
  if (cause instanceof ZodError) {
    return cause.issues
      .slice(0, MAX_LOGGED_ISSUES)
      .map(issue => `${issue.path.join('.')}:${issue.code}`)
      .join(',');
  }
  if (cause instanceof ToolError) {
    return typeof cause.cause === 'string' ? cause.cause : 'next_page';
  }
  return 'unknown';
}

function rejectedRequest(
  message: string | undefined,
  target: string | undefined,
  traceId: string | undefined,
  fix: string
): ToolError {
  const suffix = target === undefined ? '' : ` (target: ${target})`;
  return new ToolError(
    'invalid_request',
    message === undefined
      ? `the SWO API rejected the request${suffix}.`
      : `the SWO API rejected the request: ${message}${suffix}`,
    { traceId, fix }
  );
}

function mapCommonHttpError(
  status: number,
  traceId: string | undefined,
  access: string,
  internalErrorFix?: string
): ToolError {
  const base = { traceId };
  switch (status) {
    case 401:
      return new ToolError('unauthorized', 'the SWO API rejected the token.', {
        ...base,
        fix: `${NOT_FIXABLE} that SWO_API_TOKEN is invalid or expired, or belongs to another region or environment (SWO_REGION / SWO_API_URL).`,
      });
    case 403:
      return new ToolError('forbidden', 'the SWO API denied access.', {
        ...base,
        fix: `${NOT_FIXABLE} that the token lacks access to ${access}.`,
      });
    case 404:
      return new ToolError('not_found', 'the SWO API endpoint was not found.', {
        ...base,
        fix: `${NOT_FIXABLE} to check SWO_API_URL / SWO_REGION.`,
      });
    case 429:
      return new ToolError('rate_limited', 'the SWO API rate limit was hit.', {
        ...base,
        retryable: true,
        fix: 'wait before calling again and avoid rapid paging.',
      });
    case 500:
      return new ToolError('upstream_error', 'the SWO API returned an internal error.', {
        ...base,
        retryable: true,
        fix: internalErrorFix,
      });
    default:
      return new ToolError('upstream_error', `the SWO API returned HTTP ${status}.`, {
        ...base,
        retryable: status >= 500,
      });
  }
}

function groupNotFound(group: string | undefined, traceId: string | undefined): ToolError {
  return new ToolError('group_not_found', `no Log Group matched ${quoteValue(group ?? '')}.`, {
    traceId,
    fix: 'check the Log Group name in SWO (partial, case-insensitive match), or search without group. Example: {"query":"error","start_time":"-1h"}',
  });
}

const isQueryError = (message: string | undefined, target: string | undefined) =>
  message?.startsWith('Request is invalid') === true || target === 'query.filter';

function invalidQuery(message: string | undefined, traceId: string | undefined): ToolError {
  const detail = message === undefined ? '.' : `: ${message}`;
  return new ToolError('invalid_request', `the SWO API rejected the query${detail}`, {
    traceId,
    fix: 'check quoting and operators: phrases in "double quotes", AND/OR/NOT uppercase, field:value without spaces, no OR or negation on severity. Example: {"query":"host:web-01 \\"connection refused\\""}. Full syntax: get_search_syntax.',
  });
}

function mapLogsError(
  status: number,
  text: string,
  traceId: string | undefined,
  request: LogsRequest,
  token: string
): ToolError {
  if (status !== 400) {
    return mapCommonHttpError(
      status,
      traceId,
      'logs',
      'if this repeats for the same query, simplify it (OR or negation on severity fails server-side).'
    );
  }
  const { message, target } = parseErrorBody(text, token);
  if (target === 'query.group') return groupNotFound(request.group, traceId);
  if (message?.startsWith('Response is too large')) {
    return new ToolError(
      'response_too_large',
      'the SWO API refused the search because the response would be too large.',
      {
        traceId,
        fix:
          request.skipToken === undefined
            ? 'narrow the time range, lower limit, or make the query more specific. Example: {"query":"error","start_time":"-15m","limit":50}'
            : pagingFix(request.pageSize),
      }
    );
  }
  if (isQueryError(message, target)) return invalidQuery(message, traceId);
  return rejectedRequest(
    message,
    target,
    traceId,
    'check the parameter named in the message and call search_logs again.'
  );
}

function mapVelocityError(
  status: number,
  text: string,
  traceId: string | undefined,
  request: VelocityRequest,
  token: string
): ToolError {
  if (status === 404) {
    return new ToolError(
      'not_available',
      'counting log events over time is not available in this SWO region yet.',
      {
        traceId,
        fix: 'use search_logs with the same query instead; its results are samples, not counts. Tell the user that counts over time are not available in their SWO region yet.',
      }
    );
  }
  if (status !== 400) {
    return mapCommonHttpError(
      status,
      traceId,
      'logs',
      'if this repeats for the same query, simplify it or narrow the time range.'
    );
  }
  const { message, target } = parseErrorBody(text, token);
  if (target === 'query.group') return groupNotFound(request.group, traceId);
  if (isQueryError(message, target)) return invalidQuery(message, traceId);
  return rejectedRequest(
    message,
    target,
    traceId,
    'check the parameter named in the message and call analyze_log_velocity again.'
  );
}

function mapEntitiesError(
  status: number,
  text: string,
  traceId: string | undefined,
  token: string
): ToolError {
  if (status !== 400) return mapCommonHttpError(status, traceId, 'entities');
  const { message, target } = parseErrorBody(text, token);
  return rejectedRequest(
    message,
    target,
    traceId,
    'check the argument named in the message and call the tool again.'
  );
}

function logsEndpoint(baseUrl: string, request: LogsRequest, token: string): Endpoint<LogsPage> {
  return {
    path: '/v1/logs',
    url: buildLogsUrl(baseUrl, request),
    read: (body, traceId) => {
      const parsed = logsResponseSchema.parse(body);
      return {
        events: parsed.logs,
        nextPage: parseNextPage(parsed.pageInfo.nextPage),
        ...(traceId !== undefined && { traceId }),
      };
    },
    logFields: page => ({ events: page.events.length }),
    mapError: (status, text, traceId) => mapLogsError(status, text, traceId, request, token),
    timeoutFix:
      request.skipToken === undefined
        ? 'narrow the time range or make the query more specific. Example: {"query":"error","start_time":"-15m"}'
        : pagingFix(request.pageSize),
  };
}

function velocityEndpoint(
  baseUrl: string,
  request: VelocityRequest,
  token: string
): Endpoint<Velocity> {
  return {
    path: '/v1/logs/velocity',
    url: buildFilterUrl(baseUrl, '/v1/logs/velocity', request).href,
    read: body => {
      const parsed = velocityResponseSchema.parse(body);
      return {
        countedFrom: parsed.startTime,
        bucketSeconds: parsed.bucketSizeInSeconds,
        total: parsed.totalCount,
        buckets: parsed.measurements.map(({ time, value }) => ({ time, count: value })),
      };
    },
    logFields: velocity => ({ buckets: velocity.buckets.length }),
    mapError: (status, text, traceId) => mapVelocityError(status, text, traceId, request, token),
    timeoutFix:
      'narrow the time range or make the query more specific. Example: {"query":"error","start_time":"-6h"}',
  };
}

function entitiesEndpoint(
  baseUrl: string,
  request: EntitiesRequest,
  token: string
): Endpoint<EntitiesPage> {
  return {
    path: '/v1/entities',
    url: buildEntitiesUrl(baseUrl, request),
    read: body => {
      const parsed = entitiesResponseSchema(request.type).parse(body);
      if (parsed.entities.length > request.pageSize) {
        throw new ToolError(
          'upstream_error',
          'the SWO API returned more entities than requested.',
          {
            cause: TOO_MANY_ENTITIES,
          }
        );
      }
      const skipToken = parseEntitiesNextPage(parsed.pageInfo.nextPage);
      if (skipToken !== null && skipToken === request.skipToken) {
        throw new ToolError('upstream_error', 'the SWO API repeated its paging token.', {
          cause: REPEATED_SKIP_TOKEN,
        });
      }
      return { entities: parsed.entities, skipToken };
    },
    logFields: page => ({ entities: page.entities.length }),
    mapError: (status, text, traceId) => mapEntitiesError(status, text, traceId, token),
    timeoutFix:
      request.skipToken === undefined
        ? 'call again with a lower limit or a more specific name. Example: {"name":"web","limit":20}'
        : pagingFix(request.pageSize),
  };
}

function readBody<T>(endpoint: Endpoint<T>, text: string, traceId: string | undefined): T {
  try {
    return endpoint.read(JSON.parse(text), traceId);
  } catch (cause) {
    const known = cause instanceof ToolError;
    throw new ToolError(
      known ? cause.code : 'upstream_error',
      known ? cause.message : 'the SWO API returned an unexpected response.',
      {
        fix: `${NOT_FIXABLE} that the SWO API response could not be read.`,
        traceId,
        cause,
      }
    );
  }
}

export function createLogsClient(config: Config, deps: LogsClientDeps = {}): LogsClient {
  const logger = deps.logger ?? createLogger(config.logLevel, config.token);
  const sleep = deps.sleep ?? defaultSleep;
  const now = deps.now ?? (() => new Date());
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_MS;
  const headers = {
    Authorization: `Bearer ${config.token}`,
    Accept: 'application/json',
    'User-Agent': `swo-logs-mcp/${VERSION} node/${process.versions.node}`,
  };
  const cancelled = () => new ToolError('cancelled', 'the request was cancelled.');

  async function attempt<T>(
    endpoint: Endpoint<T>,
    number: number,
    signal?: AbortSignal
  ): Promise<Attempt<T>> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const started = performance.now();
    const log = (status: string | number, extra: LogFields = {}) =>
      logger.info(`GET ${endpoint.path}`, {
        status,
        ms: Math.round(performance.now() - started),
        attempt: number,
        ...extra,
      });

    let response: Response;
    let text: string;
    try {
      response = await (deps.fetch ?? fetch)(endpoint.url, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.any(signal ? [signal, timeout] : [timeout]),
      });
      text = await response.text();
    } catch (cause) {
      if (signal?.aborted) {
        log('cancelled');
        return { error: cancelled() };
      }
      if (timeout.aborted) {
        log('timeout');
        return {
          error: new ToolError(
            'timeout',
            `the SWO API did not respond within ${timeoutMs / 1000} seconds.`,
            { retryable: true, fix: endpoint.timeoutFix }
          ),
        };
      }
      log('network_error');
      logger.debug('fetch failed', { error: cause instanceof Error ? cause.message : 'unknown' });
      return {
        error: new ToolError('network_error', 'could not reach the SWO API.', {
          retryable: true,
          fix: `check network access to ${config.baseUrl}.`,
          cause,
        }),
        retryAfterMs: DEFAULT_RETRY_DELAY_MS,
      };
    }

    const traceId = cleanApiText(response.headers.get('x-trace'), config.token);
    if (response.status === 200) {
      try {
        const result = readBody(endpoint, text, traceId);
        log(200, { ...endpoint.logFields(result), trace: traceId });
        return { result };
      } catch (error) {
        const toolError = error as ToolError;
        log('invalid_body', { trace: traceId, reason: invalidBodyReason(toolError.cause) });
        return { error: toolError };
      }
    }
    log(response.status, { trace: traceId });
    const error = endpoint.mapError(response.status, text, traceId);
    return RETRYABLE_STATUSES.includes(response.status)
      ? { error, retryAfterMs: parseRetryAfter(response.headers.get('retry-after'), now()) }
      : { error };
  }

  async function request<T>(endpoint: Endpoint<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) throw cancelled();
    const first = await attempt(endpoint, 1, signal);
    if ('result' in first) return first.result;
    if (first.retryAfterMs === undefined) throw first.error;
    await sleep(first.retryAfterMs, signal).catch(() => undefined);
    if (signal?.aborted) throw cancelled();
    const second = await attempt(endpoint, 2, signal);
    if ('result' in second) return second.result;
    throw second.error;
  }

  return {
    search(logsRequest, signal) {
      logger.debug('GET /v1/logs request', { filter: JSON.stringify(logsRequest.filter) });
      return request(logsEndpoint(config.baseUrl, logsRequest, config.token), signal);
    },
    velocity(velocityRequest, signal) {
      logger.debug('GET /v1/logs/velocity request', {
        filter: JSON.stringify(velocityRequest.filter),
      });
      return request(velocityEndpoint(config.baseUrl, velocityRequest, config.token), signal);
    },
    listEntities(entitiesRequest, signal) {
      logger.debug('GET /v1/entities request', {
        type: entitiesRequest.type,
        name: JSON.stringify(entitiesRequest.name ?? ''),
      });
      return request(entitiesEndpoint(config.baseUrl, entitiesRequest, config.token), signal);
    },
  };
}
