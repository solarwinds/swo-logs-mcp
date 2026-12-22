import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  entitiesBody,
  entityTypesBody,
  EVENTS,
  HOSTS,
  LOG_SOURCES,
  NEXT_PAGE_WITH_ENTITY,
  OLDER_EVENTS,
  pageBody,
  TRACE_ID,
} from './fixtures.js';

export type RecordedRequest = { method: string; url: URL; headers: IncomingHttpHeaders };
export type MockServer = { url: string; requests: RecordedRequest[]; close(): Promise<void> };

type Route = { status: number; body: unknown };

function entitiesOf(url: URL): unknown[] {
  const type = url.searchParams.get('type')?.toLowerCase();
  if (type === 'logsource') return LOG_SOURCES;
  if (type === 'host') return HOSTS;
  return [];
}

function route(url: URL): Route {
  if (url.pathname === '/v1/entities') return { status: 200, body: entitiesBody(entitiesOf(url)) };
  if (url.pathname === '/v1/metadata/entities/types')
    return { status: 200, body: entityTypesBody() };
  if (url.pathname !== '/v1/logs') return { status: 404, body: { message: 'Not found' } };
  if (url.searchParams.has('skipToken')) return { status: 200, body: pageBody(OLDER_EVENTS) };
  return { status: 200, body: pageBody(EVENTS, NEXT_PAGE_WITH_ENTITY) };
}

export async function startMockServer(): Promise<MockServer> {
  const requests: RecordedRequest[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    requests.push({ method: req.method ?? '', url, headers: req.headers });
    const { status, body } = route(url);
    res.writeHead(status, { 'content-type': 'application/json', 'x-trace': TRACE_ID });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close(error => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
