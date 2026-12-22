import { describe, expect, test } from 'vitest';
import { ConfigError, loadConfig } from '../../src/config.js';
import { redact } from '../../src/core/errors.js';
import { formatSearchResult, type SearchOutput } from '../../src/core/format.js';
import {
  decodeSkipToken,
  encodeSkipToken,
  MAX_SKIP_TOKEN_LENGTH,
  type SearchParams,
} from '../../src/core/skipToken.js';
import type { Logger } from '../../src/logger.js';
import { EVENTS, skipTokenFor } from '../support/fixtures.js';

const warnings: string[] = [];
const logger: Logger = {
  error: () => undefined,
  warn: message => void warnings.push(message),
  info: () => undefined,
  debug: () => undefined,
};

const SEARCH: SearchParams = {
  query: '',
  start_time: '2026-11-03T12:00:00Z',
  end_time: '2026-11-04T12:00:00Z',
  group: null,
  entity_id: null,
  order: 'newest_first',
  limit: 100,
};

const format = (token: string, overrides: Partial<Parameters<typeof formatSearchResult>[0]>) =>
  formatSearchResult(
    {
      search: SEARCH,
      events: [EVENTS[0]!],
      nextPage: { skipToken: skipTokenFor('2054261744974905344') },
      resolvedEntityId: null,
      changed: false,
      continued: false,
      ...overrides,
    },
    token,
    logger
  );

describe('token shape', () => {
  test.each(['short-token', 'd]x-long-enough-token', '[long-enough-token-x'])(
    'rejects %s without echoing it',
    token => {
      expect(() => loadConfig({ SWO_API_TOKEN: token })).toThrow(ConfigError);
      expect(() => loadConfig({ SWO_API_TOKEN: token })).not.toThrow(token);
    }
  );

  test('a token overlapping the placeholder would survive redaction', () => {
    expect(redact('d]xxx', 'd]x')).toContain('d]x');
  });
});

describe('formatSearchResult', () => {
  test('output stays valid JSON when the token matches JSON syntax', () => {
    const token = '","entity_id":nu';
    expect(() => loadConfig({ SWO_API_TOKEN: token })).not.toThrow();
    const output = JSON.parse(format(token, { search: { ...SEARCH, group: 'g' } })) as SearchOutput;
    expect(output.search.group).toBe('g');
    expect(output.search.entity_id).toBeNull();
  });

  test('skip_token is never altered by redaction', () => {
    const plain = JSON.parse(format('unused-token-0000000', {})) as SearchOutput;
    const token = plain.skip_token!.slice(8, 24);
    const output = JSON.parse(format(token, {})) as SearchOutput;
    expect(output.skip_token).toBe(plain.skip_token);
    expect(decodeSkipToken(output.skip_token!).after).toBe(skipTokenFor('2054261744974905344'));
  });

  test('upstream time and severity are capped, so one event fits the budget', () => {
    warnings.length = 0;
    const event = { ...EVENTS[0]!, time: 't'.repeat(200_000), severity: 's'.repeat(200_000) };
    const text = format('unused-token-0000000', { events: [event] });
    const output = JSON.parse(text) as SearchOutput;
    expect(output.events[0]?.time).toHaveLength(256);
    expect(output.events[0]?.severity).toHaveLength(256);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(100_000);
    expect(warnings).toEqual([]);
  });

  test('worst-case single event stays under the 100 KB budget', () => {
    warnings.length = 0;
    const wide = '\u0001'.repeat(300);
    const event = {
      id: '99999999999999999999',
      time: wide,
      message: '\u0001'.repeat(10_000),
      hostname: wide,
      severity: wide,
      program: wide,
    };
    const search: SearchParams = {
      ...SEARCH,
      query: '一'.repeat(4096),
      start_time: '2026-11-03T12:00:00.123Z',
      end_time: '2026-11-04T12:00:00.123Z',
      group: '\u0001'.repeat(256),
      order: 'oldest_first',
      limit: 200,
    };
    const text = format('unused-token-0000000', {
      search,
      events: [event],
      nextPage: { skipToken: skipTokenFor('9'.repeat(20)), entityId: 'e'.repeat(256) },
      changed: true,
    });
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(100_000);
    expect(warnings).toEqual([]);
  });
});

describe('skip token', () => {
  const token = {
    ...SEARCH,
    resolved_entity_id: null,
    after: skipTokenFor('2054261744974905344'),
  };

  test('rejects a whitespace-only group, which search_logs itself rejects', () => {
    expect(() => decodeSkipToken(encodeSkipToken({ ...token, group: ' ' }))).toThrow(
      'skip_token is not valid.'
    );
  });

  test('the largest token search_logs can emit fits MAX_SKIP_TOKEN_LENGTH', () => {
    const encoded = encodeSkipToken({
      query: '一'.repeat(4096),
      start_time: '2026-11-03T12:00:00.123Z',
      end_time: '2026-11-04T12:00:00.123Z',
      group: '\u0001'.repeat(256),
      entity_id: null,
      resolved_entity_id: 'e'.repeat(256),
      order: 'oldest_first',
      limit: 200,
      after: skipTokenFor('9'.repeat(20)),
    });
    expect(encoded.length).toBeLessThanOrEqual(MAX_SKIP_TOKEN_LENGTH);
    expect(decodeSkipToken(encoded).limit).toBe(200);
  });
});
