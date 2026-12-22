import { describe, expect, test, vi } from 'vitest';
import {
  createLogsClient,
  type LogsRequest,
  type VelocityRequest,
} from '../../src/api/logsClient.js';
import { ToolError } from '../../src/core/errors.js';
import { VERSION } from '../../src/version.js';
import {
  BASE_URL,
  ENTITIES_NEXT_PAGE,
  ENTITY_ID,
  ENTITY_SKIP_TOKEN,
  entitiesBody,
  EVENTS,
  FAKE_TOKEN,
  FIXED_NOW,
  jsonResponse,
  LOG_SOURCES,
  pageBody,
  PREVIOUS_ENTITY_SKIP_TOKEN,
  SKIP_TOKEN,
  testConfig,
  TRACE_ID,
  velocityBody,
} from '../support/fixtures.js';

const request: LogsRequest = {
  filter: 'host:"web-01" error',
  startTime: '2026-11-03T12:00:00Z',
  endTime: '2026-11-04T12:00:00Z',
  direction: 'backward',
  pageSize: 50,
};

function setup(options: { timeoutMs?: number } = {}) {
  const fetchMock = vi.fn<typeof fetch>();
  const sleep = vi.fn<(ms: number, signal?: AbortSignal) => Promise<void>>(() => Promise.resolve());
  const noop = () => undefined;
  const client = createLogsClient(testConfig, {
    fetch: fetchMock,
    sleep,
    logger: { error: noop, warn: noop, info: noop, debug: noop },
    now: () => FIXED_NOW,
    ...options,
  });
  const sentUrl = (call = 0) => new URL(fetchMock.mock.calls[call]?.[0] as string);
  const sentInit = (call = 0) => fetchMock.mock.calls[call]?.[1];
  return { client, fetchMock, sleep, sentUrl, sentInit };
}

async function failure(promise: Promise<unknown>): Promise<ToolError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError);
    return error as ToolError;
  }
  throw new Error('expected a ToolError');
}

const hangingFetch: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    const abort = () => reject(new DOMException('This operation was aborted', 'AbortError'));
    if (init?.signal?.aborted) abort();
    else init?.signal?.addEventListener('abort', abort);
  });

describe('request', () => {
  test('sends exact params to the configured endpoint', async () => {
    const { client, fetchMock, sentUrl } = setup();
    fetchMock.mockResolvedValueOnce(jsonResponse(pageBody()));
    await client.search({ ...request, group: 'prod' });
    const url = sentUrl();
    expect(`${url.origin}${url.pathname}`).toBe(`${BASE_URL}/v1/logs`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      filter: 'host:"web-01" error',
      startTime: '2026-11-03T12:00:00Z',
      endTime: '2026-11-04T12:00:00Z',
      direction: 'backward',
      pageSize: '50',
      group: 'prod',
    });
  });

  test('forward direction, entityId beats group, skipToken, empty filter omitted', async () => {
    const { client, fetchMock, sentUrl } = setup();
    fetchMock.mockResolvedValueOnce(jsonResponse(pageBody()));
    await client.search({
      ...request,
      filter: '',
      direction: 'forward',
      pageSize: 1,
      group: 'prod',
      entityId: ENTITY_ID,
      skipToken: SKIP_TOKEN,
    });
    expect(Object.fromEntries(sentUrl().searchParams)).toEqual({
      startTime: '2026-11-03T12:00:00Z',
      endTime: '2026-11-04T12:00:00Z',
      direction: 'forward',
      pageSize: '1',
      entityId: ENTITY_ID,
      skipToken: SKIP_TOKEN,
    });
  });

  test('sends auth and user-agent headers, GET, redirect error and a signal', async () => {
    const { client, fetchMock, sentInit } = setup();
    fetchMock.mockResolvedValueOnce(jsonResponse(pageBody()));
    await client.search(request);
    const init = sentInit();
    expect(init?.headers).toEqual({
      Authorization: `Bearer ${FAKE_TOKEN}`,
      Accept: 'application/json',
      'User-Agent': `swo-logs-mcp/${VERSION} node/${process.versions.node}`,
    });
    expect(init?.method).toBe('GET');
    expect(init?.redirect).toBe('error');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('retry', () => {
  test('429 with Retry-After: 2 sleeps 2 s, then succeeds', async () => {
    const { client, fetchMock, sleep } = setup();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, 429, { 'retry-after': '2' }))
      .mockResolvedValueOnce(jsonResponse(pageBody()));
    const page = await client.search(request);
    expect(page.events).toHaveLength(3);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep.mock.calls[0]?.[0]).toBe(2000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(fetchMock.mock.calls[0]?.[0]);
  });

  test('network error is retried once and can succeed', async () => {
    const { client, fetchMock, sleep } = setup();
    fetchMock
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(jsonResponse(pageBody()));
    expect((await client.search(request)).events).toHaveLength(3);
    expect(sleep.mock.calls[0]?.[0]).toBe(1000);
  });
});

describe('cancel and timeout', () => {
  test('abort during fetch → cancelled, no retry', async () => {
    const { client, fetchMock, sleep } = setup();
    fetchMock.mockImplementation(hangingFetch);
    const controller = new AbortController();
    const pending = failure(client.search(request, controller.signal));
    controller.abort();
    const error = await pending;
    expect(error.code).toBe('cancelled');
    expect(error.retryable).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  test('abort during the retry wait → cancelled, no second attempt', async () => {
    const { client, fetchMock, sleep } = setup();
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({}, 429)));
    const controller = new AbortController();
    sleep.mockImplementation((_ms, signal) => {
      controller.abort();
      return signal?.aborted ? Promise.reject(new Error('aborted')) : Promise.resolve();
    });
    const error = await failure(client.search(request, controller.signal));
    expect(error.code).toBe('cancelled');
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('attempt timeout → timeout, no retry', async () => {
    const { client, fetchMock, sleep } = setup({ timeoutMs: 20 });
    fetchMock.mockImplementation(hangingFetch);
    const error = await failure(client.search(request));
    expect(error.code).toBe('timeout');
    expect(error.message).toBe('the SWO API did not respond within 0.02 seconds.');
    expect(error.retryable).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  test.each<[string, Partial<LogsRequest>, string]>([
    [
      'a first call',
      {},
      'narrow the time range or make the query more specific. Example: {"query":"error","start_time":"-15m"}',
    ],
    [
      'a continuation',
      { skipToken: SKIP_TOKEN },
      'call again with the same skip_token and a lower limit. Example: {"skip_token":"<same skip_token>","limit":25}',
    ],
  ])('timeout fix for %s', async (_name, extra, fix) => {
    const { client, fetchMock } = setup({ timeoutMs: 20 });
    fetchMock.mockImplementation(hangingFetch);
    expect((await failure(client.search({ ...request, ...extra }))).fix).toBe(fix);
  });
});

describe('unreadable 200 body', () => {
  test.each<[string, () => Response, string]>([
    [
      'not JSON',
      () => new Response('<html>', { status: 200, headers: { 'x-trace': TRACE_ID } }),
      'json_syntax',
    ],
    [
      'a non-numeric event id',
      () => jsonResponse(pageBody([{ ...EVENTS[0], id: 'abc' }])),
      'logs.0.id:invalid_format',
    ],
    [
      'a malformed nextPage',
      () => jsonResponse(pageBody(EVENTS, '/v1/logs?skipToken=%20')),
      'next_page',
    ],
  ])('%s is logged with its reason and no body content', async (_name, response, reason) => {
    const info = vi.fn();
    const noop = () => undefined;
    const client = createLogsClient(testConfig, {
      fetch: () => Promise.resolve(response()),
      logger: { error: noop, warn: noop, info, debug: noop },
    });
    expect((await failure(client.search(request))).code).toBe('upstream_error');
    expect(info.mock.calls).toEqual([
      [
        'GET /v1/logs',
        {
          status: 'invalid_body',
          ms: expect.any(Number) as number,
          attempt: 1,
          trace: TRACE_ID,
          reason,
        },
      ],
    ]);
  });
});

describe('listEntities', () => {
  test('sends type, name, pageSize and the upstream skipToken to /v1/entities', async () => {
    const { client, fetchMock, sentUrl } = setup();
    fetchMock.mockResolvedValueOnce(jsonResponse(entitiesBody(LOG_SOURCES, ENTITIES_NEXT_PAGE)));
    const page = await client.listEntities({
      type: 'LogSource',
      name: 'web',
      pageSize: 2,
      skipToken: PREVIOUS_ENTITY_SKIP_TOKEN,
    });
    const url = sentUrl();
    expect(`${url.origin}${url.pathname}`).toBe(`${BASE_URL}/v1/entities`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      type: 'LogSource',
      name: 'web',
      pageSize: '2',
      skipToken: PREVIOUS_ENTITY_SKIP_TOKEN,
    });
    expect(page.entities.map(entity => entity.id)).toEqual(LOG_SOURCES.map(source => source.id));
    expect(page.skipToken).toBe(ENTITY_SKIP_TOKEN);
  });

  test('a skipToken that comes back unchanged fails as an unreadable body', async () => {
    const info = vi.fn();
    const noop = () => undefined;
    const client = createLogsClient(testConfig, {
      fetch: () => Promise.resolve(jsonResponse(entitiesBody(LOG_SOURCES, ENTITIES_NEXT_PAGE))),
      logger: { error: noop, warn: noop, info, debug: noop },
    });
    const error = await failure(
      client.listEntities({ type: 'LogSource', pageSize: 2, skipToken: ENTITY_SKIP_TOKEN })
    );
    expect(error.code).toBe('upstream_error');
    expect(error.traceId).toBe(TRACE_ID);
    expect(info.mock.calls).toEqual([
      [
        'GET /v1/entities',
        {
          status: 'invalid_body',
          ms: expect.any(Number) as number,
          attempt: 1,
          trace: TRACE_ID,
          reason: 'repeated_skip_token',
        },
      ],
    ]);
  });

  test('an entity of another type is logged as an unreadable body', async () => {
    const info = vi.fn();
    const noop = () => undefined;
    const client = createLogsClient(testConfig, {
      fetch: () =>
        Promise.resolve(jsonResponse(entitiesBody([{ ...LOG_SOURCES[0], type: 'Host' }]))),
      logger: { error: noop, warn: noop, info, debug: noop },
    });
    const error = await failure(client.listEntities({ type: 'LogSource', pageSize: 10 }));
    expect(error.code).toBe('upstream_error');
    expect(info.mock.calls).toEqual([
      [
        'GET /v1/entities',
        {
          status: 'invalid_body',
          ms: expect.any(Number) as number,
          attempt: 1,
          trace: TRACE_ID,
          reason: 'entities.0:custom',
        },
      ],
    ]);
  });

  test('a timeout suggests a lower limit or a more specific name', async () => {
    const { client, fetchMock } = setup({ timeoutMs: 20 });
    fetchMock.mockImplementation(hangingFetch);
    const error = await failure(client.listEntities({ type: 'LogSource', pageSize: 100 }));
    expect(error.fix).toBe(
      'call again with a lower limit or a more specific name. Example: {"name":"web","limit":20}'
    );
  });
});

describe('velocity', () => {
  const velocityRequest: VelocityRequest = {
    filter: 'error',
    startTime: '2026-11-03T12:00:00Z',
    endTime: '2026-11-04T12:00:00Z',
  };

  test.each<[string, Partial<VelocityRequest>, Record<string, string>]>([
    ['filter and window', {}, { filter: 'error' }],
    ['group', { group: 'prod' }, { filter: 'error', group: 'prod' }],
    [
      'entityId over group, empty filter omitted',
      { filter: '', group: 'prod', entityId: ENTITY_ID },
      { entityId: ENTITY_ID },
    ],
  ])('sends %s to /v1/logs/velocity without paging params', async (_name, extra, expected) => {
    const { client, fetchMock, sentUrl } = setup();
    fetchMock.mockResolvedValueOnce(jsonResponse(velocityBody([1, 2])));
    await client.velocity({ ...velocityRequest, ...extra });
    const url = sentUrl();
    expect(`${url.origin}${url.pathname}`).toBe(`${BASE_URL}/v1/logs/velocity`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      startTime: '2026-11-03T12:00:00Z',
      endTime: '2026-11-04T12:00:00Z',
      ...expected,
    });
  });

  test('reads buckets, normalizes times and keeps counts above 2^31', async () => {
    const { client, fetchMock } = setup();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        startTime: '2026-12-18T11:38:26Z',
        endTime: '2026-12-18T12:38:27.753243554Z',
        bucketSizeInSeconds: 90,
        totalCount: 2 ** 40 + 1,
        measurements: [
          { time: '2026-12-18T11:37:30Z', value: 2 ** 40 },
          { time: '2026-12-18T11:39:00.000000000Z', value: 1 },
        ],
      })
    );
    expect(await client.velocity(velocityRequest)).toEqual({
      countedFrom: '2026-12-18T11:38:26Z',
      bucketSeconds: 90,
      total: 2 ** 40 + 1,
      buckets: [
        { time: '2026-12-18T11:37:30Z', count: 2 ** 40 },
        { time: '2026-12-18T11:39:00Z', count: 1 },
      ],
    });
  });

  test.each<[string, unknown, string]>([
    ['a negative count', velocityBody([-1], { totalCount: 0 }), 'measurements.0.value:too_small'],
    [
      'a fractional count',
      velocityBody([1.5], { totalCount: 0 }),
      'measurements.0.value:invalid_type',
    ],
    [
      'a count beyond 2^53',
      velocityBody([2 ** 53], { totalCount: 0 }),
      'measurements.0.value:too_big',
    ],
    [
      'a missing totalCount',
      { ...velocityBody([1]), totalCount: undefined },
      'totalCount:invalid_type',
    ],
    [
      'a missing startTime',
      { ...velocityBody([1]), startTime: undefined },
      'startTime:invalid_type',
    ],
    ['an unreadable startTime', velocityBody([1], { startTime: 'yesterday' }), 'startTime:custom'],
    [
      'a zero bucket size',
      { ...velocityBody([1]), bucketSizeInSeconds: 0 },
      'bucketSizeInSeconds:too_small',
    ],
    [
      'an unreadable bucket time',
      { ...velocityBody([]), measurements: [{ time: 'yesterday', value: 1 }] },
      'measurements.0.time:custom',
    ],
  ])('%s is an unreadable body', async (_name, body, reason) => {
    const info = vi.fn();
    const noop = () => undefined;
    const client = createLogsClient(testConfig, {
      fetch: () => Promise.resolve(jsonResponse(body)),
      logger: { error: noop, warn: noop, info, debug: noop },
    });
    expect((await failure(client.velocity(velocityRequest))).code).toBe('upstream_error');
    expect(info.mock.calls).toEqual([
      [
        'GET /v1/logs/velocity',
        {
          status: 'invalid_body',
          ms: expect.any(Number) as number,
          attempt: 1,
          trace: TRACE_ID,
          reason,
        },
      ],
    ]);
  });

  test('429 is retried once', async () => {
    const { client, fetchMock } = setup();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, 429))
      .mockResolvedValueOnce(jsonResponse(velocityBody([4])));
    expect((await client.velocity(velocityRequest)).total).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('a timeout suggests a narrower window', async () => {
    const { client, fetchMock } = setup({ timeoutMs: 20 });
    fetchMock.mockImplementation(hangingFetch);
    expect((await failure(client.velocity(velocityRequest))).fix).toBe(
      'narrow the time range or make the query more specific. Example: {"query":"error","start_time":"-6h"}'
    );
  });
});
