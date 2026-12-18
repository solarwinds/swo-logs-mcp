import { spawn } from 'node:child_process';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { SearchOutput } from '../../src/core/format.js';
import type { VelocityOutput } from '../../src/core/velocity.js';
import { EVENTS, FAKE_TOKEN, LOG_SOURCES } from '../support/fixtures.js';
import type { LogSourcesOutput } from '../support/mcpClient.js';
import { startMockServer, type MockServer } from '../support/mockServer.js';

const ENTRY = 'dist/index.js';

let mock: MockServer;

beforeAll(async () => {
  mock = await startMockServer();
});

afterAll(async () => {
  await mock.close();
});

beforeEach(() => {
  mock.requests.length = 0;
});

function runRaw(env: Record<string, string>, messages: object[], expectedResponses: number) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [ENTRY], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
      const responses = stdout.split('\n').filter(line => line.includes('"id"')).length;
      if (responses >= expectedResponses) child.stdin.end();
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('server did not exit within 10s'));
    }, 10_000);
    child.on('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.on('error', () => undefined);
    if (expectedResponses === 0) child.stdin.end();
    else for (const message of messages) child.stdin.write(`${JSON.stringify(message)}\n`);
  });
}

describe('raw spawn', () => {
  test('stdout is JSON-RPC 2.0 only and stderr leaks nothing', async () => {
    const { code, stdout, stderr } = await runRaw(
      { SWO_API_TOKEN: FAKE_TOKEN, SWO_API_URL: mock.url, SWO_LOGS_MCP_LOG_LEVEL: 'debug' },
      [
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-06-18',
            capabilities: {},
            clientInfo: { name: 'raw-client', version: '0.0.0' },
          },
        },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'search_logs', arguments: { query: 'hello', limit: 3 } },
        },
        {
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'list_log_sources', arguments: {} },
        },
        {
          jsonrpc: '2.0',
          id: 5,
          method: 'tools/call',
          params: { name: 'analyze_log_velocity', arguments: { query: 'hello' } },
        },
      ],
      5
    );

    expect(code).toBe(0);
    const lines = stdout.split('\n').filter(line => line !== '');
    const messages = lines.map(line => JSON.parse(line) as Record<string, unknown>);
    for (const message of messages) {
      expect(message.jsonrpc).toBe('2.0');
      expect('method' in message || 'result' in message || 'error' in message).toBe(true);
    }
    const byId = new Map(messages.map(message => [message.id, message]));
    expect(byId.get(1)).toHaveProperty('result.serverInfo.name', 'swo-logs-mcp');
    expect(byId.get(2)).toHaveProperty('result.tools.length', 4);
    const { result } = byId.get(3) as {
      result: { content: { type: string; text: string }[]; isError?: boolean };
    };
    expect(result).not.toHaveProperty('structuredContent');
    expect(result.isError).toBeFalsy();
    expect(result.content).toHaveLength(1);
    expect(result.content[0]!.type).toBe('text');
    const output = JSON.parse(result.content[0]!.text) as SearchOutput;
    expect(output.returned).toBe(EVENTS.length);
    expect(output.events.map(event => event.id)).toEqual(EVENTS.map(event => event.id).reverse());
    expect(stdout).not.toContain(FAKE_TOKEN);

    const sources = byId.get(4) as { result: { content: { text: string }[] } };
    const listed = JSON.parse(sources.result.content[0]!.text) as LogSourcesOutput;
    expect(listed.sources.map(source => source.id)).toEqual(LOG_SOURCES.map(source => source.id));

    const counted = byId.get(5) as { result: { content: { text: string }[]; isError?: boolean } };
    expect(counted.result.isError).toBeFalsy();
    const velocity = JSON.parse(counted.result.content[0]!.text) as VelocityOutput;
    expect(velocity.summary).toMatchObject({
      total: 94,
      buckets: 61,
      peak: { time: '2026-11-03T20:00:00Z', count: 42 },
    });

    expect(mock.requests.map(request => request.url.pathname).sort()).toEqual([
      '/v1/entities',
      '/v1/logs',
      '/v1/logs/velocity',
    ]);
    const velocityRequest = mock.requests.find(
      request => request.url.pathname === '/v1/logs/velocity'
    );
    expect(velocityRequest?.url.searchParams.get('filter')).toBe('hello');
    expect(stderr).toContain('[swo-logs-mcp] info');
    expect(stderr).toContain('GET /v1/logs');
    expect(stderr).toContain('GET /v1/entities');
    expect(stderr).toContain('GET /v1/logs/velocity');
    expect(stderr).not.toContain(FAKE_TOKEN);
    for (const event of EVENTS) expect(stderr).not.toContain(event.message);
  });

  test('missing token exits 1 with a stderr message and empty stdout', async () => {
    const { code, stdout, stderr } = await runRaw({ SWO_API_URL: mock.url }, [], 0);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain('configuration error: SWO_API_TOKEN is not set');
    expect(stderr.trim().split('\n')).toHaveLength(1);
    expect(mock.requests).toHaveLength(0);
  });
});
