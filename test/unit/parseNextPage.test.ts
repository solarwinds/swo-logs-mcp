import { describe, expect, test } from 'vitest';
import { parseNextPage } from '../../src/api/schema.js';
import { ToolError } from '../../src/core/errors.js';
import {
  ENTITY_ID,
  NEXT_PAGE,
  NEXT_PAGE_WITH_ENTITY,
  SKIP_TOKEN,
  skipTokenFor,
} from '../support/fixtures.js';

function expectUpstreamError(nextPage: string) {
  try {
    parseNextPage(nextPage);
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
