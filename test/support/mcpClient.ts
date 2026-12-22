import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { expect } from 'vitest';
import type { EntityListItem } from '../../src/core/entityList.js';
import type { SearchOutput } from '../../src/core/format.js';
import type { VelocityOutput } from '../../src/core/velocity.js';
import { createServer } from '../../src/server.js';
import { FAKE_TOKEN, FIXED_NOW, testConfig } from './fixtures.js';

export type LogSourcesOutput = {
  sources: EntityListItem[];
  returned: number;
  has_more: boolean;
  skip_token: string | null;
  notice: string | null;
};

const clients: Client[] = [];

export async function connect(upstream: Response[] | typeof fetch = [], token = testConfig.token) {
  const requests: URL[] = [];
  const queue = Array.isArray(upstream) ? [...upstream] : null;
  const fetchMock: typeof fetch = (input, init) => {
    requests.push(new URL(input instanceof Request ? input.url : input));
    if (!Array.isArray(upstream)) return upstream(input, init);
    const response = queue?.shift();
    return response ? Promise.resolve(response) : Promise.reject(new Error('no mock response'));
  };
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer(
    { ...testConfig, token },
    {
      fetch: fetchMock,
      now: () => FIXED_NOW,
      sleep: () => Promise.resolve(),
    }
  );
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  clients.push(client);

  const call = async (name: string, args?: Record<string, unknown>) => {
    const result = await client.callTool(args === undefined ? { name } : { name, arguments: args });
    expect(JSON.stringify(result)).not.toContain(FAKE_TOKEN);
    const first = result.content[0];
    const text = first?.type === 'text' ? first.text : '';
    return { result, text };
  };
  const search = async (args?: Record<string, unknown>) => {
    const { result, text } = await call('search_logs', args);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toBeUndefined();
    expect(result.content).toHaveLength(1);
    return JSON.parse(text) as SearchOutput;
  };
  const searchError = async (args?: Record<string, unknown>) => {
    const { result, text } = await call('search_logs', args);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(result.content).toHaveLength(1);
    return text;
  };
  const velocity = async (args?: Record<string, unknown>) => {
    const { result, text } = await call('analyze_log_velocity', args);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toBeUndefined();
    expect(result.content).toHaveLength(1);
    expect(text).toBe(JSON.stringify(JSON.parse(text)));
    return JSON.parse(text) as VelocityOutput;
  };
  const velocityError = async (args?: Record<string, unknown>) => {
    const { result, text } = await call('analyze_log_velocity', args);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(result.content).toHaveLength(1);
    return text;
  };
  const listSources = async (args?: Record<string, unknown>) => {
    const { result, text } = await call('list_log_sources', args);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toBeUndefined();
    expect(result.content).toHaveLength(1);
    return { output: JSON.parse(text) as LogSourcesOutput, text };
  };
  const listSourcesError = async (args?: Record<string, unknown>) => {
    const { result, text } = await call('list_log_sources', args);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(result.content).toHaveLength(1);
    return text;
  };
  return {
    client,
    requests,
    call,
    search,
    searchError,
    velocity,
    velocityError,
    listSources,
    listSourcesError,
  };
}

export async function closeClients(): Promise<void> {
  await Promise.all(clients.splice(0).map(client => client.close()));
}
