import { describe, expect, test } from 'vitest';
import { parseRetryAfter } from '../../src/api/retryAfter.js';
import { loadConfig } from '../../src/config.js';
import { redact, truncate } from '../../src/core/errors.js';
import { selectCount } from '../../src/core/format.js';

const LONE_SURROGATE = /\p{Cs}/u;

function tuples<T>(values: readonly T[], length: number): T[][] {
  if (length === 0) return [[]];
  return tuples(values, length - 1).flatMap(head => values.map(value => [...head, value]));
}

const upTo = <T>(values: readonly T[], max: number): T[][] =>
  Array.from({ length: max + 1 }, (_, length) => tuples(values, length)).flat();

describe('redact', () => {
  test.each(['abcdefghijklmnop', 'ab"cd\\efghijklmnop'])(
    'hides %s and its escaped form in every text, and is idempotent',
    token => {
      expect(() => loadConfig({ SWO_API_TOKEN: token })).not.toThrow();
      const escaped = JSON.stringify(token).slice(1, -1);
      const half = Math.floor(token.length / 2);
      const pieces = [
        token,
        escaped,
        token.slice(0, half),
        token.slice(half),
        '[',
        ']',
        '[redacted]',
        'x',
      ];
      const texts = upTo(pieces, 3).map(parts => parts.join(''));
      const broken = texts.filter(text => {
        const result = redact(text, token);
        return (
          result.includes(token) || result.includes(escaped) || redact(result, token) !== result
        );
      });
      expect(texts).toHaveLength(585);
      expect(broken).toEqual([]);
    }
  );
});

describe('truncate', () => {
  test.each([1, 2, 3, 4, 5, 6])('cap %i: longest prefix that splits no surrogate pair', cap => {
    const texts = upTo(['a', '😀', '\uD83D', '\uDE00'], 3).map(parts => parts.join(''));
    const broken = texts.filter(text => {
      const result = truncate(text, cap);
      const lengthOk = text.length <= cap ? result === text : result.length >= cap - 1;
      const wellFormedOk = LONE_SURROGATE.test(text) || !LONE_SURROGATE.test(result);
      return !(result.length <= cap && text.startsWith(result) && lengthOk && wellFormedOk);
    });
    expect(texts).toHaveLength(85);
    expect(broken).toEqual([]);
  });
});

describe('selectCount', () => {
  test.each([0, 1, 2, 3, 4])('%i fetched: in range and fits the budget unless one', fetched => {
    const sizes = [1, 3, 5];
    const broken: unknown[] = [];
    for (const budget of [2, 4, 6]) {
      for (const rendered of tuples(sizes, 4)) {
        for (const eventSizes of tuples(sizes, 3)) {
          const size = (count: number) => rendered[count - 1] ?? 0;
          const count = selectCount(fetched, budget, size, index => eventSizes[index] ?? 0);
          const ok =
            fetched === 0
              ? count === 0
              : count >= 1 && count <= fetched && (count === 1 || size(count) <= budget);
          if (!ok) broken.push({ budget, rendered, eventSizes, count });
        }
      }
    }
    expect(broken).toEqual([]);
  });
});

describe('parseRetryAfter', () => {
  test.each<[string | null, number]>([
    [null, 1000],
    ['', 1000],
    ['   ', 1000],
    ['soon', 1000],
    ['0', 0],
    ['0.0001', 0.1],
    ['1.5', 1500],
    [' 5 ', 5000],
    ['6', 5000],
    ['99999999999999999999', 5000],
    ['2026-12-21T11:00:00Z', 0],
    ['2026-12-21T12:00:00Z', 0],
    ['2026-12-21T12:00:03Z', 3000],
    ['2026-12-21T13:00:00Z', 5000],
    ['Mon, 21 Dec 2026 11:00:00 GMT', 0],
    ['Mon, 21 Dec 2026 12:00:03 GMT', 3000],
    ['Mon, 21 Dec 2026 13:00:00 GMT', 5000],
  ])('%j → %d ms', (header, expected) => {
    expect(parseRetryAfter(header, new Date('2026-12-21T12:00:00Z'))).toBeCloseTo(expected);
  });

  test('a negative number stays within 0 to 5000 ms', () => {
    const delay = parseRetryAfter('-1', new Date('2026-12-21T12:00:00Z'));
    expect(delay).toBeGreaterThanOrEqual(0);
    expect(delay).toBeLessThanOrEqual(5000);
  });
});
