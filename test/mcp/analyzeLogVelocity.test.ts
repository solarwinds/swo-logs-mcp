import { afterEach, describe, expect, test } from 'vitest';
import { ANALYZE_LOG_VELOCITY_USAGE } from '../../src/guidance/instructions.js';
import {
  BASE_URL,
  ENTITY_ID,
  FAKE_TOKEN,
  jsonResponse,
  routeNotFoundResponse,
  TRACE_ID,
  unauthorizedResponse,
  velocityBody,
  VELOCITY_ERROR_BODIES,
  VELOCITY_VALUES,
} from '../support/fixtures.js';
import { closeClients, connect } from '../support/mcpClient.js';

type Args = Record<string, unknown>;

const WINDOW = { startTime: '2026-11-03T12:00:00Z', endTime: '2026-11-04T12:00:00Z' };
const NO_MATCH_NOTICE =
  'No events matched between 2026-11-03T12:00:00Z and 2026-11-04T12:00:00Z. Try a wider time range, removing group/entity_id, or a simpler query. Malformed queries return no results instead of an error; see get_search_syntax.';

const FIX = {
  noPaging:
    'counts cover the whole window in one call, with no paging, order or limit; to zoom in, narrow start_time/end_time instead. Example: {"query":"error","start_time":"-1h"}',
  bucket:
    'SWO picks the bucket size from the window length (bucket_seconds in the result); narrow start_time/end_time for finer buckets. Example: {"query":"error","start_time":"-1h"}',
  fallback:
    'the supported arguments are query, start_time, end_time, group and entity_id. Example: {"query":"error","start_time":"-1h"}',
  searchText:
    'put the search text in query. Example: {"query":"\\"connection refused\\"","start_time":"-1h"}',
  attribute:
    'this is not a separate argument; filter inside query with host:, program: or severity:. Example: {"query":"host:web-01 severity:error","start_time":"-1h"}',
  query:
    'send the query on one line without control characters. Example: {"query":"host:web-01 \\"connection refused\\""}',
  startTime:
    'use ISO 8601 with zone (2026-11-03T13:00:00Z), a date (2026-11-03), relative (-15m, -2h, -7d) or now. Example: {"start_time":"-2h"}',
  range: 'use a start_time earlier than end_time. Example: {"start_time":"-2h","end_time":"-1h"}',
  tooLong:
    'use a window of at most 45 days, or count a longer period in several calls. Example: {"start_time":"-30d"}',
  entityId:
    'use the exact entity ID (letters, digits, . _ : -), or use group with a Log Group name. Example: {"entity_id":"e-1234567890123456789"}',
  scope: 'set only one of them. Example: {"group":"production"}',
  rejected: 'check the parameter named in the message and call analyze_log_velocity again.',
};

const params = (url: URL | undefined) => Object.fromEntries(url?.searchParams ?? []);

afterEach(closeClients);

describe('analyze_log_velocity', () => {
  test('counts the default window and summarizes the buckets', async () => {
    const { requests, velocity } = await connect([jsonResponse(velocityBody(VELOCITY_VALUES))]);
    const output = await velocity({ query: 'error' });
    expect(Object.keys(output)).toEqual([
      'search',
      'bucket_seconds',
      'summary',
      'series',
      'notice',
    ]);
    expect(output.search).toEqual({
      query: 'error',
      start_time: '2026-11-03T12:00:00Z',
      end_time: '2026-11-04T12:00:00Z',
      group: null,
      entity_id: null,
    });
    expect(output.bucket_seconds).toBe(1440);
    expect(output.summary).toEqual({
      total: 94,
      buckets: 61,
      peak: { time: '2026-11-03T20:00:00Z', count: 42 },
      first_non_zero: { time: '2026-11-03T19:36:00Z', count: 7 },
      last_non_zero: { time: '2026-11-04T03:36:00Z', count: 3 },
    });
    expect(output.series).toHaveLength(61);
    expect(output.series[0]).toEqual({ time: '2026-11-03T11:36:00Z', count: 0 });
    expect(output.series.at(-1)).toEqual({ time: '2026-11-04T11:36:00Z', count: 0 });
    expect(output.notice).toBeNull();
    expect(requests).toHaveLength(1);
    expect(`${requests[0]?.origin}${requests[0]?.pathname}`).toBe(`${BASE_URL}/v1/logs/velocity`);
    expect(params(requests[0])).toEqual({ filter: 'error', ...WINDOW });
  });

  test('a token that matches JSON syntax leaves the output intact', async () => {
    const count = async (token?: string) => {
      const { velocity } = await connect([jsonResponse(velocityBody(VELOCITY_VALUES))], token);
      return velocity({ query: 'error' });
    };
    expect(await count('"total":94,"buckets"')).toEqual(await count());
  });

  test.each<[string, Args, Record<string, string>]>([
    [
      'group and zoned times',
      { group: 'prod', start_time: '2026-11-03T13:00:00+01:00', end_time: '2026-11-04' },
      { group: 'prod', startTime: '2026-11-03T12:00:00Z', endTime: '2026-11-04T00:00:00Z' },
    ],
    ['entity_id without query', { entity_id: ENTITY_ID }, { entityId: ENTITY_ID, ...WINDOW }],
    [
      'relative times',
      { query: 'severity:error', start_time: '-1h', end_time: '-30m' },
      {
        filter: 'severity:error',
        startTime: '2026-11-04T11:00:00Z',
        endTime: '2026-11-04T11:30:00Z',
      },
    ],
  ])('sends %s upstream', async (_name, args, expected) => {
    const { requests, velocity } = await connect([jsonResponse(velocityBody([1]))]);
    await velocity(args);
    expect(params(requests[0])).toEqual(expected);
  });

  test('a scope without events gives empty buckets and the no-match notice', async () => {
    const { velocity } = await connect([
      jsonResponse({
        startTime: '2026-11-04T12:00:00Z',
        endTime: '2026-11-04T12:00:00Z',
        bucketSizeInSeconds: 1440,
        totalCount: 0,
        measurements: [],
      }),
    ]);
    expect(await velocity({ entity_id: 'e-1' })).toEqual({
      search: {
        query: '',
        start_time: '2026-11-03T12:00:00Z',
        end_time: '2026-11-04T12:00:00Z',
        group: null,
        entity_id: 'e-1',
      },
      bucket_seconds: 1440,
      summary: { total: 0, buckets: 0, peak: null, first_non_zero: null, last_non_zero: null },
      series: [],
      notice: NO_MATCH_NOTICE,
    });
  });

  test('all-zero buckets give the no-match notice', async () => {
    const { velocity } = await connect([jsonResponse(velocityBody([0, 0, 0]))]);
    const output = await velocity({ query: 'nothing' });
    expect(output.summary).toMatchObject({ total: 0, buckets: 3, peak: null });
    expect(output.notice).toBe(NO_MATCH_NOTICE);
  });

  test('a window start cut by SWO is reported in notice', async () => {
    const { velocity } = await connect([
      jsonResponse(
        velocityBody([4, 5], {
          first: '2026-11-03T12:12:00Z',
          bucketSeconds: 720,
          startTime: '2026-11-03T12:12:00Z',
        })
      ),
    ]);
    const output = await velocity({ query: 'error' });
    expect(output.search.start_time).toBe('2026-11-03T12:00:00Z');
    expect(output.summary.total).toBe(9);
    expect(output.notice).toBe(
      'SWO counted from 2026-11-03T12:12:00Z, not from the requested start_time 2026-11-03T12:00:00Z. Earlier events are not included in total or series.'
    );
  });

  test('more than 120 buckets are summed into at most 120 points', async () => {
    const values = Array.from({ length: 241 }, (_, index) => (index === 200 ? 9 : 1));
    const { velocity } = await connect([
      jsonResponse(velocityBody(values, { first: '2026-11-03T12:00:00Z', bucketSeconds: 5 })),
    ]);
    const output = await velocity({ query: 'error' });
    expect(output.bucket_seconds).toBe(5);
    expect(output.series_bucket_seconds).toBe(15);
    expect(output.series).toHaveLength(81);
    expect(output.series.slice(0, 2)).toEqual([
      { time: '2026-11-03T12:00:00Z', count: 3 },
      { time: '2026-11-03T12:00:15Z', count: 3 },
    ]);
    expect(output.summary).toMatchObject({
      total: 249,
      buckets: 241,
      peak: { time: '2026-11-03T12:16:40Z', count: 9 },
    });
  });

  test('the token is redacted from the result', async () => {
    const { call } = await connect([jsonResponse(velocityBody([1]))]);
    const { text } = await call('analyze_log_velocity', { query: FAKE_TOKEN });
    expect(text).toContain('"query":"[redacted]"');
  });
});

describe('no arguments', () => {
  test.each<[string, Args | undefined]>([
    ['no arguments', undefined],
    ['an empty object', {}],
    ['all given arguments null', { query: null, group: null }],
  ])('%s returns the usage guide without an upstream call', async (_name, args) => {
    const { requests, call } = await connect([jsonResponse(velocityBody([1]))]);
    const { result, text } = await call('analyze_log_velocity', args);
    expect(result.isError).toBeFalsy();
    expect(text).toBe(ANALYZE_LOG_VELOCITY_USAGE);
    expect(ANALYZE_LOG_VELOCITY_USAGE.length).toBeLessThanOrEqual(700);
    expect(requests).toHaveLength(0);
  });
});

describe('bad arguments', () => {
  test.each<[string, Args, string, string]>([
    [
      'order',
      { query: 'error', order: 'oldest_first' },
      'no argument named "order".',
      FIX.noPaging,
    ],
    ['limit', { limit: 50 }, 'no argument named "limit".', FIX.noPaging],
    ['skip_token', { skip_token: 'abc' }, 'no argument named "skip_token".', FIX.noPaging],
    ['cursor', { cursor: 'abc' }, 'no argument named "cursor".', FIX.noPaging],
    ['pageSize', { pageSize: 10 }, 'no argument named "pageSize".', FIX.noPaging],
    ['interval', { interval: '1m' }, 'no argument named "interval".', FIX.bucket],
    ['bucket_size', { bucket_size: 60 }, 'no argument named "bucket_size".', FIX.bucket],
    ['filter', { filter: 'error' }, 'no argument named "filter".', FIX.searchText],
    ['severity', { severity: 'error' }, 'no argument named "severity".', FIX.attribute],
    [
      'camelCase startTime',
      { startTime: '-1h' },
      'no argument named "startTime".',
      'argument names are lowercase with underscores; use start_time. Example: {"start_time":"-2h"}',
    ],
    ['an unknown key', { foo: 1 }, 'no argument named "foo".', FIX.fallback],
  ])('%s', async (_name, args, message, fix) => {
    const { requests, velocityError } = await connect([jsonResponse(velocityBody([1]))]);
    expect(await velocityError(args)).toBe(
      `analyze_log_velocity error (invalid_argument): analyze_log_velocity has ${message}\nFix: ${fix}`
    );
    expect(requests).toHaveLength(0);
  });

  test.each<[string, Args, string, string]>([
    [
      'unparseable start_time',
      { start_time: 'yesterday' },
      'start_time "yesterday" is not valid.',
      FIX.startTime,
    ],
    [
      'start_time after end_time',
      { start_time: 'now', end_time: '-1h' },
      'start_time (2026-11-04T12:00:00Z) must be before end_time (2026-11-04T11:00:00Z).',
      FIX.range,
    ],
    [
      'a window over 45 days',
      { start_time: '-46d' },
      'the time range from 2026-09-19T12:00:00Z to 2026-11-04T12:00:00Z is longer than 45 days.',
      FIX.tooLong,
    ],
    ['non-string query', { query: 5 }, 'query must be a string, got number.', FIX.query],
    [
      'query with a line break',
      { query: 'a\nb' },
      'query contains control characters (for example a line break).',
      FIX.query,
    ],
    ['entity_id with a space', { entity_id: 'a b' }, 'entity_id "a b" is not valid.', FIX.entityId],
    [
      'group together with entity_id',
      { group: 'prod', entity_id: ENTITY_ID },
      'group and entity_id cannot be used together.',
      FIX.scope,
    ],
  ])('%s', async (_name, args, message, fix) => {
    const { requests, velocityError } = await connect([jsonResponse(velocityBody([1]))]);
    expect(await velocityError(args)).toBe(
      `analyze_log_velocity error (invalid_argument): ${message}\nFix: ${fix}`
    );
    expect(requests).toHaveLength(0);
  });

  test('a 45-day window is accepted', async () => {
    const { requests, velocity } = await connect([jsonResponse(velocityBody([1]))]);
    await velocity({ start_time: '-45d' });
    expect(params(requests[0])).toMatchObject({ startTime: '2026-09-20T12:00:00Z' });
  });
});

describe('upstream errors', () => {
  const rejected = (detail: string) => [
    `analyze_log_velocity error (invalid_request): the SWO API rejected the request: ${detail}`,
    `Fix: ${FIX.rejected}`,
    `trace_id: ${TRACE_ID}`,
  ];

  test.each<{ name: string; responses: () => Response[]; lines: string[] }>([
    {
      name: '404 route not found means not available in this region',
      responses: () => [routeNotFoundResponse()],
      lines: [
        'analyze_log_velocity error (not_available): counting log events over time is not available in this SWO region yet.',
        'Fix: use search_logs with the same query instead; its results are samples, not counts. Tell the user that counts over time are not available in their SWO region yet.',
      ],
    },
    {
      name: '400 cannot parse timestamp',
      responses: () => [jsonResponse(VELOCITY_ERROR_BODIES.badTime, 400)],
      lines: rejected('Cannot parse timestamp (target: query.startTime)'),
    },
    {
      name: '400 start after end',
      responses: () => [jsonResponse(VELOCITY_ERROR_BODIES.startAfterEnd, 400)],
      lines: rejected('start time must be less than end time (target: query.startTime)'),
    },
    {
      name: '400 range too long',
      responses: () => [jsonResponse(VELOCITY_ERROR_BODIES.tooLong, 400)],
      lines: rejected('time range must not be longer than 45 days (target: query.startTime)'),
    },
    {
      name: '400 group does not exist',
      responses: () => [jsonResponse(VELOCITY_ERROR_BODIES.groupNotFound, 400)],
      lines: [
        'analyze_log_velocity error (group_not_found): no Log Group matched "nope".',
        'Fix: check the Log Group name in SWO (partial, case-insensitive match), or search without group. Example: {"query":"error","start_time":"-1h"}',
        `trace_id: ${TRACE_ID}`,
      ],
    },
    {
      name: '400 invalid filter',
      responses: () => [jsonResponse({ message: 'bad filter', target: 'query.filter' }, 400)],
      lines: [
        'analyze_log_velocity error (invalid_request): the SWO API rejected the query: bad filter',
        'Fix: check quoting and operators: phrases in "double quotes", AND/OR/NOT uppercase, field:value without spaces, no OR or negation on severity. Example: {"query":"host:web-01 \\"connection refused\\""}. Full syntax: get_search_syntax.',
        `trace_id: ${TRACE_ID}`,
      ],
    },
    {
      name: '401 from the gateway',
      responses: () => [unauthorizedResponse()],
      lines: [
        'analyze_log_velocity error (unauthorized): the SWO API rejected the token.',
        'Fix: this cannot be fixed by changing the arguments. Tell the user that SWO_API_TOKEN is invalid or expired, or belongs to another region or environment (SWO_REGION / SWO_API_URL).',
        `trace_id: ${TRACE_ID}`,
      ],
    },
    {
      name: '500',
      responses: () => [jsonResponse({ message: 'internal' }, 500)],
      lines: [
        'analyze_log_velocity error (upstream_error): the SWO API returned an internal error.',
        'Fix: if this repeats for the same query, simplify it or narrow the time range.',
        'Retryable: yes, wait a few seconds.',
        `trace_id: ${TRACE_ID}`,
      ],
    },
    {
      name: '503 after the retry',
      responses: () => [jsonResponse({}, 503), jsonResponse({}, 503)],
      lines: [
        'analyze_log_velocity error (upstream_error): the SWO API returned HTTP 503.',
        'Retryable: yes, wait a few seconds.',
        `trace_id: ${TRACE_ID}`,
      ],
    },
    {
      name: '200 with a negative count',
      responses: () => [jsonResponse(velocityBody([-1], { totalCount: 0 }))],
      lines: [
        'analyze_log_velocity error (upstream_error): the SWO API returned an unexpected response.',
        'Fix: this cannot be fixed by changing the arguments. Tell the user that the SWO API response could not be read.',
        `trace_id: ${TRACE_ID}`,
      ],
    },
  ])('$name', async ({ responses, lines }) => {
    const queued = responses();
    const { requests, velocityError } = await connect(queued);
    expect(await velocityError({ query: 'error', group: 'nope' })).toBe(lines.join('\n'));
    expect(requests).toHaveLength(queued.length);
  });

  test('a 404 from /v1/logs keeps its endpoint-not-found error', async () => {
    const { searchError } = await connect([routeNotFoundResponse()]);
    expect((await searchError({ query: 'error' })).split('\n')[0]).toBe(
      'search_logs error (not_found): the SWO API endpoint was not found.'
    );
  });
});
