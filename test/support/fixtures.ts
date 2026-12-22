import type { Config } from '../../src/config.js';

export const FAKE_TOKEN = 'test-token-DO-NOT-LEAK-7f3a';
export const BASE_URL = 'https://api.na-01.cloud.solarwinds.com';
export const FIXED_NOW = new Date('2026-11-04T12:00:00Z');
export const ENTITY_ID = 'e-1234567890123456789';
export const TRACE_ID = 'trace-0123456789abcdef';

export const testConfig: Config = { token: FAKE_TOKEN, baseUrl: BASE_URL, logLevel: 'error' };

export const skipTokenFor = (id: string) => Buffer.from(id, 'utf8').toString('base64url');

export const EVENTS = [
  {
    id: '2054261744974905344',
    time: '2026-11-03T13:09:48Z',
    message: 'hello 10',
    hostname: '10.0.0.142',
    severity: 'INFO',
    program: '',
  },
  {
    id: '2054261749169209345',
    time: '2026-11-03T13:09:49Z',
    message: 'hello 11',
    hostname: '10.0.0.142',
    severity: 'INFO',
    program: 'app',
  },
  {
    id: '2054261753363513346',
    time: '2026-11-03T13:09:50Z',
    message: 'hello 12',
    hostname: 'web-01',
    severity: '',
    program: 'nginx',
  },
];

export const OLDER_EVENTS = [
  {
    id: '2054261732392005632',
    time: '2026-11-03T13:09:45Z',
    message: 'hello 8',
    hostname: '10.0.0.142',
    severity: 'ERROR',
    program: 'app',
  },
  {
    id: '2054261736586309633',
    time: '2026-11-03T13:09:46Z',
    message: 'hello 9',
    hostname: '10.0.0.142',
    severity: 'INFO',
    program: '',
  },
];

export const SKIP_TOKEN = skipTokenFor('2054261744974905344');

export const NEXT_PAGE = `/v1/logs?pageSize=3&startTime=2026-11-03T12%3A00%3A00Z&endTime=2026-11-04T12%3A00%3A00Z&skipToken=${SKIP_TOKEN}&direction=backward`;
export const NEXT_PAGE_WITH_ENTITY = `/v1/logs?pageSize=3&startTime=2026-11-03T12%3A00%3A00Z&endTime=2026-11-04T12%3A00%3A00Z&entityId=${ENTITY_ID}&skipToken=${SKIP_TOKEN}&direction=backward`;

export function pageBody(logs: unknown[] = EVENTS, nextPage = '') {
  return { logs, pageInfo: { nextPage, prevPage: '' } };
}

export const ERROR_BODIES = {
  groupNotFound: { message: 'Group does not exist', target: 'query.group' },
  tooLarge: { message: 'Response is too large. Refine request.' },
  badTime: { message: 'Invalid time format', target: 'query.startTime' },
  unauthorized: { code: 'Unauthorized', message: 'Auth is not provided.' },
  internal: { message: 'An internal and likely temporary error occurred' },
};

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-trace': TRACE_ID, ...headers },
  });
}

export function unauthorizedResponse(): Response {
  return new Response(JSON.stringify(ERROR_BODIES.unauthorized), {
    status: 401,
    headers: { 'content-type': 'text/plain', 'x-trace': TRACE_ID },
  });
}

export const ENTITY_SKIP_TOKEN = 'bmV4dFBhZ2Ut+ZS0xMDAx/OTgxNjU5MDkzMzE5OTgzNQ==';
export const PREVIOUS_ENTITY_SKIP_TOKEN = 'bmV4dFBhZ2UtZS0xMDAwMDAwMDAwMDAwMDAwMDAwMDAx';
export const ENTITIES_NEXT_PAGE = `/v1/entities?type=LogSource&pageSize=2&skipToken=${ENTITY_SKIP_TOKEN}`;

export const LOG_SOURCES = [
  {
    id: 'e-17992673595778157635',
    type: 'LogSource',
    name: 'web-01',
    displayName: 'web-01',
    createdTime: '2026-10-01T08:00:00Z',
    lastSeenTime: '2026-11-04T11:58:00Z',
    healthscore: { score: null, category: null },
    attributes: { hostname: 'web-01', hostnameOrIP: 'web-01', logDestinationID: 'd-1' },
  },
  {
    id: 'e-17992673595778157636',
    type: 'LogSource',
    name: '10.0.0.142',
    displayName: 'Edge router',
    createdTime: '2026-09-15T10:30:00Z',
    lastSeenTime: '2026-10-20T07:00:00Z',
    healthscore: { score: null, category: null },
    attributes: { hostname: '10.0.0.142', hostnameOrIP: '10.0.0.142', logDestinationID: 'd-1' },
  },
];

export const MORE_LOG_SOURCES = [
  {
    id: 'e-17992673595778157637',
    type: 'LogSource',
    name: 'db-01',
    displayName: null,
    createdTime: null,
    lastSeenTime: null,
  },
];

export function entitiesBody(entities: unknown[] = LOG_SOURCES, nextPage = '') {
  return { entities, pageInfo: { nextPage, prevPage: '' } };
}

export function velocityBody(
  values: number[],
  options: { first?: string; bucketSeconds?: number; totalCount?: number; startTime?: string } = {}
) {
  const { first = '2026-11-03T11:36:00Z', bucketSeconds = 1440 } = options;
  const start = Date.parse(first);
  return {
    startTime: options.startTime ?? '2026-11-03T12:00:00Z',
    endTime: '2026-11-04T12:00:00.753243554Z',
    bucketSizeInSeconds: bucketSeconds,
    totalCount: options.totalCount ?? values.reduce((sum, value) => sum + value, 0),
    measurements: values.map((value, index) => ({
      time: new Date(start + index * bucketSeconds * 1000).toISOString().replace('.000Z', 'Z'),
      value,
    })),
  };
}

export const VELOCITY_VALUES = Array.from({ length: 61 }, (_, index) =>
  index === 20 ? 7 : index === 21 ? 42 : index === 22 ? 42 : index === 40 ? 3 : 0
);

export const VELOCITY_ERROR_BODIES = {
  badTime: { message: 'Cannot parse timestamp', target: 'query.startTime' },
  groupNotFound: { message: 'Group does not exist', target: 'query.group' },
  startAfterEnd: { message: 'start time must be less than end time', target: 'query.startTime' },
  tooLong: { message: 'time range must not be longer than 45 days', target: 'query.startTime' },
};

export function routeNotFoundResponse(): Response {
  return new Response(JSON.stringify({ error_msg: '404 Route Not Found' }), {
    status: 404,
    headers: { 'content-type': 'text/plain' },
  });
}
