import { afterEach, describe, expect, test } from 'vitest';
import {
  BASE_URL,
  ENTITIES_NEXT_PAGE,
  ENTITY_SKIP_TOKEN,
  entitiesBody,
  FAKE_TOKEN,
  jsonResponse,
  LOG_SOURCES,
  MORE_LOG_SOURCES,
  pageBody,
  SKIP_TOKEN,
  TRACE_ID,
} from '../support/fixtures.js';
import { closeClients, connect } from '../support/mcpClient.js';

type Args = Record<string, unknown>;

const BUDGET_BYTES = 100_000;
const OUTPUT_KEYS = ['sources', 'returned', 'has_more', 'skip_token', 'notice'];
const NOT_ALL_SENDERS =
  'In full SWO organizations most logs come from other entities (hosts, Kubernetes pods) that are not log sources; search their logs with search_logs and query host:<name>.';
const CHANGED_NOTICE =
  'skip_token continues the original listing; changed parameters were ignored. To change the listing, call list_log_sources without skip_token.';
const INVALID_SKIP_TOKEN_TEXT = [
  'list_log_sources error (invalid_skip_token): skip_token is not valid.',
  'Fix: pass skip_token exactly as returned by the previous list_log_sources result, or call list_log_sources without skip_token to start from the beginning.',
].join('\n');

const params = (url: URL | undefined) => Object.fromEntries(url?.searchParams ?? []);
const encode = (payload: unknown) => Buffer.from(JSON.stringify(payload)).toString('base64url');

afterEach(closeClients);

describe('list_log_sources', () => {
  test('without arguments lists the first page as compact JSON', async () => {
    const { requests, listSources } = await connect([jsonResponse(entitiesBody())]);
    const { output, text } = await listSources();
    expect(text).toBe(JSON.stringify(output));
    expect(Object.keys(output)).toEqual(OUTPUT_KEYS);
    expect(output).toEqual({
      sources: [
        {
          id: 'e-17992673595778157635',
          name: 'web-01',
          last_seen: '2026-11-04T11:58:00Z',
          created: '2026-10-01T08:00:00Z',
        },
        {
          id: 'e-17992673595778157636',
          name: '10.0.0.142',
          display_name: 'Edge router',
          last_seen: '2026-10-20T07:00:00Z',
          created: '2026-09-15T10:30:00Z',
        },
      ],
      returned: 2,
      has_more: false,
      skip_token: null,
      notice: null,
    });
    expect(requests).toHaveLength(1);
    expect(`${requests[0]?.origin}${requests[0]?.pathname}`).toBe(`${BASE_URL}/v1/entities`);
    expect(params(requests[0])).toEqual({ type: 'LogSource', pageSize: '100' });
  });

  test.each<[string, Args, Record<string, string>]>([
    ['name and limit', { name: 'web', limit: 20 }, { name: 'web', pageSize: '20' }],
    [
      'a trimmed name and a numeric string limit',
      { name: ' web ', limit: '5' },
      { name: 'web', pageSize: '5' },
    ],
    [
      'a blank name and null values',
      { name: '  ', limit: null, skip_token: null },
      { pageSize: '100' },
    ],
  ])('sends %s upstream', async (_name, args, expected) => {
    const { requests, listSources } = await connect([jsonResponse(entitiesBody())]);
    await listSources(args);
    expect(params(requests[0])).toEqual({ type: 'LogSource', ...expected });
  });

  test('pages to completion, sending the upstream token back unchanged', async () => {
    const { requests, listSources } = await connect([
      jsonResponse(entitiesBody(LOG_SOURCES, ENTITIES_NEXT_PAGE)),
      jsonResponse(entitiesBody(MORE_LOG_SOURCES)),
    ]);
    const first = await listSources({ name: 'e', limit: 2 });
    expect(first.output).toMatchObject({ returned: 2, has_more: true, notice: null });
    expect(first.output.skip_token).toMatch(/^[A-Za-z0-9_-]+$/);

    const second = await listSources({ skip_token: first.output.skip_token });
    expect(params(requests[1])).toEqual({
      type: 'LogSource',
      name: 'e',
      pageSize: '2',
      skipToken: ENTITY_SKIP_TOKEN,
    });
    expect(second.output).toEqual({
      sources: [{ id: 'e-17992673595778157637', name: 'db-01', last_seen: null, created: null }],
      returned: 1,
      has_more: false,
      skip_token: null,
      notice: null,
    });
  });

  test('a listed id can be passed to search_logs as entity_id', async () => {
    const { requests, listSources, search } = await connect([
      jsonResponse(entitiesBody()),
      jsonResponse(pageBody()),
    ]);
    const { output } = await listSources();
    const id = output.sources[0]?.id;
    await search({ query: 'error', entity_id: id });
    expect(`${requests[1]?.origin}${requests[1]?.pathname}`).toBe(`${BASE_URL}/v1/logs`);
    expect(params(requests[1])).toMatchObject({ entityId: 'e-17992673595778157635' });
  });

  test('an empty page with more to come keeps paging and reaches later sources', async () => {
    const { requests, listSources } = await connect([
      jsonResponse(entitiesBody([], ENTITIES_NEXT_PAGE)),
      jsonResponse(entitiesBody(MORE_LOG_SOURCES)),
    ]);
    const first = await listSources({ limit: 2 });
    expect(first.output).toMatchObject({
      sources: [],
      returned: 0,
      has_more: true,
      notice: 'This page is empty, but more may exist. Pass skip_token to continue.',
    });

    const second = await listSources({ skip_token: first.output.skip_token });
    expect(params(requests[1])).toMatchObject({ skipToken: ENTITY_SKIP_TOKEN });
    expect(second.output.sources.map(source => source.id)).toEqual(['e-17992673595778157637']);
  });

  test('a continuation can change limit; a changed name is ignored with a notice', async () => {
    const { requests, listSources } = await connect([
      jsonResponse(entitiesBody(LOG_SOURCES, ENTITIES_NEXT_PAGE)),
      jsonResponse(entitiesBody([])),
    ]);
    const first = await listSources({ name: 'web', limit: 2 });
    const second = await listSources({
      skip_token: first.output.skip_token,
      name: 'db',
      limit: 50,
    });
    expect(params(requests[1])).toMatchObject({ name: 'web', pageSize: '50' });
    expect(second.output.notice).toBe(
      `${CHANGED_NOTICE} No more log sources; the list is complete.`
    );
  });

  test('a continuation with the same name after trimming has no changed notice', async () => {
    const { requests, listSources } = await connect([
      jsonResponse(entitiesBody(LOG_SOURCES, ENTITIES_NEXT_PAGE)),
      jsonResponse(entitiesBody(MORE_LOG_SOURCES)),
    ]);
    const first = await listSources({ name: 'web', limit: 2 });
    const second = await listSources({ skip_token: first.output.skip_token, name: ' web ' });
    expect(params(requests[1])).toMatchObject({ name: 'web' });
    expect(second.output.notice).toBeNull();
  });

  test.each<[string, Args, string]>([
    ['no sources', {}, `No log sources found. ${NOT_ALL_SENDERS}`],
    [
      'no match for a name',
      { name: 'web' },
      `No log sources matched name "web". Try a shorter part of the name. ${NOT_ALL_SENDERS}`,
    ],
  ])('explains an empty result with %s', async (_name, args, notice) => {
    const { listSources } = await connect([jsonResponse(entitiesBody([]))]);
    const { output } = await listSources(args);
    expect(output).toMatchObject({ returned: 0, has_more: false, skip_token: null, notice });
  });

  test('cleans names: redacts the token, replaces control characters, cuts to 128', async () => {
    const source = {
      ...LOG_SOURCES[0],
      name: `host\n${FAKE_TOKEN}`,
      displayName: 'x'.repeat(300),
    };
    const { listSources } = await connect([jsonResponse(entitiesBody([source]))]);
    const { output } = await listSources();
    expect(output.sources[0]?.name).toBe('host [redacted]');
    expect(output.sources[0]?.display_name).toBe('x'.repeat(128));
  });

  test('a token that matches JSON syntax or skip_token leaves the output intact', async () => {
    const list = async (token?: string) => {
      const { listSources } = await connect(
        [jsonResponse(entitiesBody(LOG_SOURCES, ENTITIES_NEXT_PAGE))],
        token
      );
      return (await listSources()).output;
    };
    const plain = await list();
    expect(plain.skip_token).not.toBeNull();
    expect(await list('"has_more":true,"skip')).toEqual(plain);
    expect(await list(plain.skip_token?.slice(8, 28))).toEqual(plain);
  });

  test('a source without a name is listed with an empty name', async () => {
    const source = { ...MORE_LOG_SOURCES[0], name: null, displayName: 'Edge router' };
    const { listSources } = await connect([jsonResponse(entitiesBody([source]))]);
    const { output } = await listSources();
    expect(output.sources).toEqual([
      {
        id: 'e-17992673595778157637',
        name: '',
        display_name: 'Edge router',
        last_seen: null,
        created: null,
      },
    ]);
  });

  test.each([
    ['control characters', '\u0001'.repeat(20)],
    ['letters', 'yesterday'],
    ['more than 40 characters', '2'.repeat(41)],
  ])('replaces a time with %s by null', async (_name, time) => {
    const source = { ...LOG_SOURCES[0], createdTime: time, lastSeenTime: time };
    const { listSources } = await connect([jsonResponse(entitiesBody([source]))]);
    const { output } = await listSources();
    expect(output.sources[0]).toMatchObject({ last_seen: null, created: null });
  });

  test('a full page of worst-case sources stays within the 100 KB budget', async () => {
    const sources = Array.from({ length: 100 }, (_, index) => ({
      id: `e-${String(index).padStart(62, '9')}`,
      type: 'LogSource',
      name: '€'.repeat(300),
      displayName: '中'.repeat(300),
      createdTime: '9'.repeat(40),
      lastSeenTime: '9'.repeat(40),
    }));
    const nextPage = (char: string) => `/v1/entities?skipToken=${char.repeat(510)}==`;
    const { listSources } = await connect([
      jsonResponse(entitiesBody(LOG_SOURCES, nextPage('A'))),
      jsonResponse(entitiesBody(sources, nextPage('B'))),
    ]);
    const first = await listSources({ name: 'ä'.repeat(256) });
    const { output, text } = await listSources({
      skip_token: first.output.skip_token,
      name: 'changed',
    });
    expect(output).toMatchObject({ returned: 100, has_more: true });
    expect(output.notice).toBe(CHANGED_NOTICE);
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThanOrEqual(BUDGET_BYTES);
  });
});

describe('list_log_sources argument errors', () => {
  test.each<[string, Args, string, string]>([
    [
      'an alias of name',
      { host: 'web-01' },
      'list_log_sources has no argument named "host".',
      'put the name or part of it in name. Example: {"name":"web"}',
    ],
    [
      'a wrongly cased name',
      { Name: 'web' },
      'list_log_sources has no argument named "Name".',
      'argument names are lowercase with underscores; use name. Example: {"name":"web"}',
    ],
    [
      'a null-valued type',
      { type: null },
      'list_log_sources has no argument named "type".',
      'list_log_sources lists one entity type only; omit type. Example: {"name":"web"}',
    ],
    [
      'a paging alias',
      { cursor: 'abc' },
      'list_log_sources has no argument named "cursor".',
      'to get the next items, pass the skip_token value from the previous result as skip_token. Example: {"skip_token":"<skip_token from the previous result>"}',
    ],
    [
      'an unknown name',
      { sort: 'last_seen' },
      'list_log_sources has no argument named "sort".',
      'the supported arguments are name, limit and skip_token. Example: {"name":"web"}',
    ],
    [
      'a non-string name',
      { name: 42 },
      'name must be a string, got number.',
      'use a name or part of it, up to 256 characters on one line, or omit name. Example: {"name":"web"}',
    ],
    [
      'a name with a line break',
      { name: 'web\n01' },
      'name "web\\n01" is not valid.',
      'use a name or part of it, up to 256 characters on one line, or omit name. Example: {"name":"web"}',
    ],
    [
      'a limit above 100',
      { limit: 101 },
      'limit 101 is not valid.',
      'use a whole number from 1 to 100. Example: {"limit":50}',
    ],
    [
      'a non-string skip_token',
      { skip_token: 5 },
      'skip_token must be a string, got number.',
      'pass skip_token exactly as returned by the previous list_log_sources result, or call list_log_sources without skip_token to start from the beginning.',
    ],
  ])('rejects %s without an upstream call', async (_name, args, message, fix) => {
    const { requests, listSourcesError } = await connect();
    expect(await listSourcesError(args)).toBe(
      [`list_log_sources error (invalid_argument): ${message}`, `Fix: ${fix}`].join('\n')
    );
    expect(requests).toHaveLength(0);
  });

  test('rejects garbage, foreign and tampered skip_tokens without an upstream call', async () => {
    const { requests, listSourcesError } = await connect();
    const valid = { v: 1, type: 'LogSource', name: null, limit: 2, after: ENTITY_SKIP_TOKEN };
    const searchLogsToken = encode({ v: 2, query: '', limit: 100, after: SKIP_TOKEN });
    for (const skipToken of [
      'not a token!',
      'Z2FyYmFnZQ',
      searchLogsToken,
      encode({ ...valid, v: 2 }),
      encode({ ...valid, type: 'Host' }),
      encode({ ...valid, limit: 101 }),
      encode({ ...valid, name: '' }),
      encode({ ...valid, after: 'has spaces' }),
    ]) {
      expect(await listSourcesError({ skip_token: skipToken })).toBe(INVALID_SKIP_TOKEN_TEXT);
    }
    expect(requests).toHaveLength(0);
  });
});

describe('list_log_sources upstream errors', () => {
  test('a paging token the API repeats is an upstream error, not an endless listing', async () => {
    const { listSources, listSourcesError } = await connect([
      jsonResponse(entitiesBody(LOG_SOURCES, ENTITIES_NEXT_PAGE)),
      jsonResponse(entitiesBody(MORE_LOG_SOURCES, ENTITIES_NEXT_PAGE)),
    ]);
    const first = await listSources({ limit: 2 });
    expect(await listSourcesError({ skip_token: first.output.skip_token })).toBe(
      [
        'list_log_sources error (upstream_error): the SWO API repeated its paging token.',
        'Fix: this cannot be fixed by changing the arguments. Tell the user that the SWO API response could not be read.',
        `trace_id: ${TRACE_ID}`,
      ].join('\n')
    );
  });

  test('a page with more sources than the limit is an upstream error, not a cut list', async () => {
    const { listSourcesError } = await connect([jsonResponse(entitiesBody(LOG_SOURCES))]);
    expect(await listSourcesError({ limit: 1 })).toBe(
      [
        'list_log_sources error (upstream_error): the SWO API returned more entities than requested.',
        'Fix: this cannot be fixed by changing the arguments. Tell the user that the SWO API response could not be read.',
        `trace_id: ${TRACE_ID}`,
      ].join('\n')
    );
  });

  test('map to plain-text errors with the tool name', async () => {
    const { listSourcesError } = await connect([
      jsonResponse({ message: 'Forbidden' }, 403),
      jsonResponse({ message: 'Invalid page size', target: 'query.pageSize' }, 400),
      jsonResponse(entitiesBody([{ ...LOG_SOURCES[0], type: 'Host' }])),
    ]);
    expect(await listSourcesError()).toBe(
      [
        'list_log_sources error (forbidden): the SWO API denied access.',
        'Fix: this cannot be fixed by changing the arguments. Tell the user that the token lacks access to entities.',
        `trace_id: ${TRACE_ID}`,
      ].join('\n')
    );
    expect(await listSourcesError()).toBe(
      [
        'list_log_sources error (invalid_request): the SWO API rejected the request: Invalid page size (target: query.pageSize)',
        'Fix: check the argument named in the message and call the tool again.',
        `trace_id: ${TRACE_ID}`,
      ].join('\n')
    );
    expect(await listSourcesError()).toBe(
      [
        'list_log_sources error (upstream_error): the SWO API returned an unexpected response.',
        'Fix: this cannot be fixed by changing the arguments. Tell the user that the SWO API response could not be read.',
        `trace_id: ${TRACE_ID}`,
      ].join('\n')
    );
  });
});
