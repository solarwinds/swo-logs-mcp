import { afterEach, describe, expect, test } from 'vitest';
import {
  BASE_URL,
  ENTITY_SKIP_TOKEN,
  entitiesBody,
  HOSTS,
  HOSTS_NEXT_PAGE,
  jsonResponse,
  LOG_SOURCES,
  MORE_HOSTS,
  pageBody,
  TRACE_ID,
} from '../support/fixtures.js';
import { closeClients, connect } from '../support/mcpClient.js';

type Args = Record<string, unknown>;

const BUDGET_BYTES = 100_000;
const OUTPUT_KEYS = ['entities', 'returned', 'has_more', 'skip_token', 'notice'];
const TYPE_FIX =
  'use one entity type name from list_entity_types, such as Host or KubernetesPod. Example: {"type":"Host","name":"web"}';
const CHANGED_NOTICE =
  'skip_token continues the original listing; changed parameters were ignored. To change the listing, call list_entities without skip_token.';
const INVALID_SKIP_TOKEN_TEXT = [
  'list_entities error (invalid_skip_token): skip_token is not valid.',
  'Fix: pass skip_token exactly as returned by the previous list_entities result, or call list_entities without skip_token to start from the beginning.',
].join('\n');

const params = (url: URL | undefined) => Object.fromEntries(url?.searchParams ?? []);
const encode = (payload: unknown) => Buffer.from(JSON.stringify(payload)).toString('base64url');

afterEach(closeClients);

describe('list_entities', () => {
  test('lists the first page of the given type as compact JSON', async () => {
    const { requests, listEntities } = await connect([jsonResponse(entitiesBody(HOSTS))]);
    const { output, text } = await listEntities({ type: 'Host' });
    expect(text).toBe(JSON.stringify(output));
    expect(Object.keys(output)).toEqual(OUTPUT_KEYS);
    expect(output).toEqual({
      entities: [
        {
          id: 'e-10000000000000000001',
          name: 'web-01',
          last_seen: '2026-11-04T11:59:00Z',
          created: '2026-11-03T07:00:00Z',
        },
        {
          id: 'e-10000000000000000002',
          name: 'db-01',
          display_name: 'Primary database',
          last_seen: '2026-11-04T11:58:30Z',
          created: '2026-10-12T09:00:00Z',
        },
      ],
      returned: 2,
      has_more: false,
      skip_token: null,
      notice: null,
    });
    expect(requests).toHaveLength(1);
    expect(`${requests[0]?.origin}${requests[0]?.pathname}`).toBe(`${BASE_URL}/v1/entities`);
    expect(params(requests[0])).toEqual({ type: 'Host', pageSize: '100' });
  });

  test.each<[string, Args, Record<string, string>]>([
    [
      'type, name and limit',
      { type: 'KubernetesPod', name: 'web', limit: 20 },
      { type: 'KubernetesPod', name: 'web', pageSize: '20' },
    ],
    [
      'a trimmed type and name',
      { type: ' Host ', name: ' web ', limit: '5' },
      { type: 'Host', name: 'web', pageSize: '5' },
    ],
  ])('sends %s upstream', async (_name, args, expected) => {
    const { requests, listEntities } = await connect([jsonResponse(entitiesBody([]))]);
    await listEntities(args);
    expect(params(requests[0])).toEqual(expected);
  });

  test('accepts entities whose type differs from the requested type only in case', async () => {
    const { requests, listEntities } = await connect([jsonResponse(entitiesBody(HOSTS))]);
    const { output } = await listEntities({ type: 'host' });
    expect(params(requests[0])).toEqual({ type: 'host', pageSize: '100' });
    expect(output.returned).toBe(2);
  });

  test('pages to completion, keeping type and name in skip_token', async () => {
    const { requests, listEntities } = await connect([
      jsonResponse(entitiesBody(HOSTS, HOSTS_NEXT_PAGE)),
      jsonResponse(entitiesBody(MORE_HOSTS)),
    ]);
    const first = await listEntities({ type: 'Host', name: 'e', limit: 2 });
    expect(first.output).toMatchObject({ returned: 2, has_more: true, notice: null });
    expect(first.output.skip_token).toMatch(/^[A-Za-z0-9_-]+$/);

    const second = await listEntities({ skip_token: first.output.skip_token });
    expect(params(requests[1])).toEqual({
      type: 'Host',
      name: 'e',
      pageSize: '2',
      skipToken: ENTITY_SKIP_TOKEN,
    });
    expect(second.output).toEqual({
      entities: [{ id: 'e-10000000000000000003', name: 'web-02', last_seen: null, created: null }],
      returned: 1,
      has_more: false,
      skip_token: null,
      notice: null,
    });
  });

  test('a continuation ignores a changed type with a notice', async () => {
    const { requests, listEntities } = await connect([
      jsonResponse(entitiesBody(HOSTS, HOSTS_NEXT_PAGE)),
      jsonResponse(entitiesBody([])),
    ]);
    const first = await listEntities({ type: 'Host', limit: 2 });
    const second = await listEntities({
      skip_token: first.output.skip_token,
      type: 'KubernetesPod',
    });
    expect(params(requests[1])).toMatchObject({ type: 'Host' });
    expect(second.output.notice).toBe(`${CHANGED_NOTICE} No more entities; the list is complete.`);
  });

  test.each(['Host', ' host ', 'HOST'])(
    'a continuation with type %j has no changed notice',
    async type => {
      const { listEntities } = await connect([
        jsonResponse(entitiesBody(HOSTS, HOSTS_NEXT_PAGE)),
        jsonResponse(entitiesBody(MORE_HOSTS)),
      ]);
      const first = await listEntities({ type: 'Host', limit: 2 });
      const second = await listEntities({ skip_token: first.output.skip_token, type });
      expect(second.output.notice).toBeNull();
    }
  );

  test('a listed id can be passed to search_logs as entity_id', async () => {
    const { requests, listEntities, search } = await connect([
      jsonResponse(entitiesBody(HOSTS)),
      jsonResponse(pageBody()),
    ]);
    const { output } = await listEntities({ type: 'Host' });
    await search({ query: 'error', entity_id: output.entities[0]?.id });
    expect(`${requests[1]?.origin}${requests[1]?.pathname}`).toBe(`${BASE_URL}/v1/logs`);
    expect(params(requests[1])).toMatchObject({ entityId: 'e-10000000000000000001' });
  });

  test.each<[string, Args, string]>([
    [
      'no entities of the type',
      { type: 'NoSuchType' },
      'No NoSuchType entities found. Check the type name with list_entity_types; an unknown type returns no entities.',
    ],
    [
      'no match for a name',
      { type: 'Host', name: 'web' },
      'No Host entities matched name "web". Try a shorter part of the name.',
    ],
  ])('explains an empty result with %s', async (_name, args, notice) => {
    const { listEntities } = await connect([jsonResponse(entitiesBody([]))]);
    const { output } = await listEntities(args);
    expect(output).toMatchObject({ returned: 0, has_more: false, skip_token: null, notice });
  });

  test('a full page of worst-case entities stays within the 100 KB budget', async () => {
    const type = `T${'y'.repeat(63)}`;
    const entities = Array.from({ length: 100 }, (_, index) => ({
      id: `e-${String(index).padStart(62, '9')}`,
      type,
      name: '€'.repeat(300),
      displayName: '中'.repeat(300),
      createdTime: '9'.repeat(40),
      lastSeenTime: '9'.repeat(40),
    }));
    const nextPage = (char: string) => `/v1/entities?skipToken=${char.repeat(510)}==`;
    const { listEntities } = await connect([
      jsonResponse(entitiesBody([], nextPage('A'))),
      jsonResponse(entitiesBody(entities, nextPage('B'))),
    ]);
    const first = await listEntities({ type, name: 'ä'.repeat(256) });
    const { output, text } = await listEntities({
      skip_token: first.output.skip_token,
      type: 'Host',
      name: 'changed',
    });
    expect(output).toMatchObject({ returned: 100, has_more: true });
    expect(output.notice).toBe(CHANGED_NOTICE);
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThanOrEqual(BUDGET_BYTES);
  });
});

describe('list_entities argument errors', () => {
  test.each<[string, Args | undefined, string, string]>([
    ['no arguments', undefined, 'type is required.', TYPE_FIX],
    ['a missing type', { name: 'web' }, 'type is required.', TYPE_FIX],
    ['a non-string type', { type: 42 }, 'type must be a string, got number.', TYPE_FIX],
    [
      'a type with a space',
      { type: 'Kubernetes Pod' },
      'type "Kubernetes Pod" is not valid.',
      TYPE_FIX,
    ],
    ['a type with punctuation', { type: 'Host;' }, 'type "Host;" is not valid.', TYPE_FIX],
    [
      'a type longer than 64 characters',
      { type: `H${'o'.repeat(64)}` },
      `type "H${'o'.repeat(64)}" is not valid.`,
      TYPE_FIX,
    ],
    [
      'an alias of type',
      { entity_type: 'Host' },
      'list_entities has no argument named "entity_type".',
      TYPE_FIX,
    ],
    [
      'an alias of name',
      { type: 'Host', host: 'web-01' },
      'list_entities has no argument named "host".',
      'put the name or part of it in name. Example: {"type":"Host","name":"web"}',
    ],
    [
      'an unknown name',
      { type: 'Host', sort: 'last_seen' },
      'list_entities has no argument named "sort".',
      'the supported arguments are type, name, limit and skip_token. Example: {"type":"Host","name":"web"}',
    ],
    [
      'a name with a line break',
      { type: 'Host', name: 'web\n01' },
      'name "web\\n01" is not valid.',
      'use a name or part of it, up to 256 characters on one line, or omit name. Example: {"type":"Host","name":"web"}',
    ],
    [
      'a limit above 100',
      { type: 'Host', limit: 101 },
      'limit 101 is not valid.',
      'use a whole number from 1 to 100. Example: {"limit":50}',
    ],
  ])('rejects %s without an upstream call', async (_name, args, message, fix) => {
    const { requests, listEntitiesError } = await connect();
    expect(await listEntitiesError(args)).toBe(
      [`list_entities error (invalid_argument): ${message}`, `Fix: ${fix}`].join('\n')
    );
    expect(requests).toHaveLength(0);
  });

  test('rejects garbage and tampered skip_tokens without an upstream call', async () => {
    const { requests, listEntitiesError } = await connect();
    const valid = { v: 1, type: 'Host', name: null, limit: 2, after: ENTITY_SKIP_TOKEN };
    for (const skipToken of [
      'not a token!',
      encode({ ...valid, type: 'Host;' }),
      encode({ ...valid, type: '' }),
      encode({ ...valid, type: null }),
      encode({ ...valid, limit: 0 }),
    ]) {
      expect(await listEntitiesError({ skip_token: skipToken })).toBe(INVALID_SKIP_TOKEN_TEXT);
    }
    expect(requests).toHaveLength(0);
  });
});

describe('list_entities upstream errors', () => {
  test('an entity of another type is an upstream error', async () => {
    const { listEntitiesError } = await connect([jsonResponse(entitiesBody(LOG_SOURCES))]);
    expect(await listEntitiesError({ type: 'Host' })).toBe(
      [
        'list_entities error (upstream_error): the SWO API returned an unexpected response.',
        'Fix: this cannot be fixed by changing the arguments. Tell the user that the SWO API response could not be read.',
        `trace_id: ${TRACE_ID}`,
      ].join('\n')
    );
  });

  test('a denied request names the tool', async () => {
    const { listEntitiesError } = await connect([jsonResponse({ message: 'Forbidden' }, 403)]);
    expect(await listEntitiesError({ type: 'Host' })).toBe(
      [
        'list_entities error (forbidden): the SWO API denied access.',
        'Fix: this cannot be fixed by changing the arguments. Tell the user that the token lacks access to entities.',
        `trace_id: ${TRACE_ID}`,
      ].join('\n')
    );
  });
});
