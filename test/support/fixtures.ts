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
