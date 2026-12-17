import { describe, expect, test } from 'vitest';
import { parseEntitiesNextPage, parseNextPage } from '../../src/api/schema.js';
import { ToolError } from '../../src/core/errors.js';
import {
  ENTITIES_NEXT_PAGE,
  ENTITY_ID,
  ENTITY_SKIP_TOKEN,
  NEXT_PAGE,
  NEXT_PAGE_WITH_ENTITY,
  SKIP_TOKEN,
  skipTokenFor,
} from '../support/fixtures.js';

function expectUpstreamError(
  nextPage: string,
  parse: (nextPage: string) => unknown = parseNextPage
) {
  try {
    parse(nextPage);
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError);
    expect((error as ToolError).code).toBe('upstream_error');
    expect((error as ToolError).message).toBe('the SWO API returned an unexpected response.');
    expect((error as ToolError).fix).toBeUndefined();
    expect((error as ToolError).retryable).toBe(false);
    return;
  }
  throw new Error('expected upstream_error');
}

describe('parseNextPage', () => {
  test('empty string means no next page', () => {
    expect(parseNextPage('')).toBeNull();
  });

  test('extracts skipToken', () => {
    expect(parseNextPage(NEXT_PAGE)).toEqual({ skipToken: SKIP_TOKEN });
  });

  test('extracts skipToken and entityId', () => {
    expect(parseNextPage(NEXT_PAGE_WITH_ENTITY)).toEqual({
      skipToken: SKIP_TOKEN,
      entityId: ENTITY_ID,
    });
  });

  test('ignores every other param, the path and a foreign origin', () => {
    const parsed = parseNextPage(
      `https://evil.example/other?filter=x&group=g&pageSize=9999&direction=tail&startTime=a&skipToken=${SKIP_TOKEN}&foo=bar`
    );
    expect(parsed).toEqual({ skipToken: SKIP_TOKEN });
  });

  test.each([
    ['missing', '/v1/logs?pageSize=3&direction=backward'],
    ['empty', '/v1/logs?skipToken='],
    ['bad chars', '/v1/logs?skipToken=ab%20cd'],
    ['not a decimal id', `/v1/logs?skipToken=${skipTokenFor('not-a-number')}`],
    ['too many digits', `/v1/logs?skipToken=${skipTokenFor('1'.repeat(21))}`],
    ['too long', `/v1/logs?skipToken=${'M'.repeat(65)}`],
    ['bad entityId', `/v1/logs?skipToken=${SKIP_TOKEN}&entityId=a%20b`],
  ])('rejects a malformed token: %s', (_name, nextPage) => {
    expectUpstreamError(nextPage);
  });
});

describe('parseEntitiesNextPage', () => {
  test('empty string means no next page', () => {
    expect(parseEntitiesNextPage('')).toBeNull();
  });

  test('keeps a raw + and = padding of the base64 token', () => {
    expect(parseEntitiesNextPage(ENTITIES_NEXT_PAGE)).toBe(ENTITY_SKIP_TOKEN);
  });

  test('percent-decodes the token and ignores every other param and the origin', () => {
    expect(
      parseEntitiesNextPage(
        `https://evil.example/other?type=Host&pageSize=9999&skipToken=${encodeURIComponent(ENTITY_SKIP_TOKEN)}&foo=bar`
      )
    ).toBe(ENTITY_SKIP_TOKEN);
  });

  test.each([
    ['missing', '/v1/entities?type=LogSource&pageSize=3'],
    ['empty', '/v1/entities?skipToken='],
    ['bad chars', '/v1/entities?skipToken=ab%20cd'],
    ['broken percent-encoding', '/v1/entities?skipToken=ab%E0'],
    ['too long', `/v1/entities?skipToken=${'A'.repeat(513)}`],
    ['too much padding', '/v1/entities?skipToken=abc==='],
  ])('rejects a malformed token: %s', (_name, nextPage) => {
    expectUpstreamError(nextPage, parseEntitiesNextPage);
  });
});
