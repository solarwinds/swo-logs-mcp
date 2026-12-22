import { describe, expect, test } from 'vitest';
import type { VelocityBucket } from '../../src/api/logsClient.js';
import { ToolError } from '../../src/core/errors.js';
import { normalizeApiTime } from '../../src/core/time.js';
import {
  downsample,
  formatVelocityResult,
  parseVelocityArgs,
  summarize,
  type VelocityOutput,
} from '../../src/core/velocity.js';
import { FAKE_TOKEN, FIXED_NOW } from '../support/fixtures.js';

const START = Date.parse('2026-11-03T12:00:00Z');
const SEARCH = {
  query: 'error',
  start_time: '2026-11-03T12:00:00Z',
  end_time: '2026-11-04T12:00:00Z',
  group: null,
  entity_id: null,
};

const timeAt = (index: number, bucketSeconds = 30) =>
  new Date(START + index * bucketSeconds * 1000).toISOString().replace('.000Z', 'Z');

const buckets = (counts: number[]): VelocityBucket[] =>
  counts.map((count, index) => ({ time: timeAt(index), count }));

const sum = (series: VelocityBucket[]) => series.reduce((acc, bucket) => acc + bucket.count, 0);

describe('summarize', () => {
  test('peak is the earliest bucket with the highest count', () => {
    const input = buckets([0, 3, 9, 1, 9, 0]);
    expect(summarize(input, 22)).toEqual({
      total: 22,
      buckets: 6,
      peak: { time: timeAt(2), count: 9 },
      first_non_zero: { time: timeAt(1), count: 3 },
      last_non_zero: { time: timeAt(4), count: 9 },
    });
  });

  test.each<[string, VelocityBucket[]]>([
    ['empty', []],
    ['all zero', buckets([0, 0, 0])],
  ])('%s has no peak or non-zero buckets', (_name, input) => {
    expect(summarize(input, 0)).toEqual({
      total: 0,
      buckets: input.length,
      peak: null,
      first_non_zero: null,
      last_non_zero: null,
    });
  });

  test('a single bucket is the peak, first and last', () => {
    const only = { time: timeAt(0), count: 5 };
    expect(summarize([only], 5)).toEqual({
      total: 5,
      buckets: 1,
      peak: only,
      first_non_zero: only,
      last_non_zero: only,
    });
  });

  test('counts above 2^31 stay exact', () => {
    const big = 2 ** 40 + 1;
    expect(summarize(buckets([big, 1]), big + 1).peak).toEqual({ time: timeAt(0), count: big });
  });
});

describe('downsample', () => {
  test.each<[number, number, number]>([
    [0, 0, 1],
    [1, 1, 1],
    [61, 61, 1],
    [120, 120, 1],
    [121, 61, 2],
    [240, 120, 2],
    [241, 81, 3],
    [1200, 120, 10],
  ])('%i buckets give %i points (factor %i)', (count, points, factor) => {
    const input = buckets(Array.from({ length: count }, (_, index) => index + 1));
    const { series, factor: actual } = downsample(input);
    expect(series).toHaveLength(points);
    expect(actual).toBe(factor);
    expect(series.length).toBeLessThanOrEqual(120);
    expect(sum(series)).toBe(sum(input));
    expect(series.map(point => point.time)).toEqual(
      input.filter((_, index) => index % factor === 0).map(bucket => bucket.time)
    );
  });

  test('sums adjacent buckets and keeps a shorter last point', () => {
    const { series } = downsample(buckets(Array.from({ length: 241 }, () => 1)));
    expect(series.slice(0, 2)).toEqual([
      { time: timeAt(0), count: 3 },
      { time: timeAt(3), count: 3 },
    ]);
    expect(series.at(-1)).toEqual({ time: timeAt(240), count: 1 });
  });

  test('returns the same buckets when no downsampling is needed', () => {
    const input = buckets([0, 1]);
    expect(downsample(input)).toEqual({ series: input, factor: 1 });
  });
});

describe('formatVelocityResult', () => {
  const format = (
    counts: number[],
    total = counts.reduce((a, b) => a + b, 0),
    countedFrom = SEARCH.start_time
  ) =>
    JSON.parse(
      formatVelocityResult(
        { search: SEARCH, countedFrom, bucketSeconds: 30, total, buckets: buckets(counts) },
        FAKE_TOKEN
      )
    ) as VelocityOutput;

  test('241 buckets: series of 81 points with series_bucket_seconds, summary from raw buckets', () => {
    const counts = Array.from({ length: 241 }, (_, index) => (index === 100 ? 50 : 1));
    const output = format(counts);
    expect(Object.keys(output)).toEqual([
      'search',
      'bucket_seconds',
      'summary',
      'series',
      'series_bucket_seconds',
      'notice',
    ]);
    expect(output.series).toHaveLength(81);
    expect(output.series_bucket_seconds).toBe(90);
    expect(output.summary.peak).toEqual({ time: timeAt(100), count: 50 });
    expect(output.summary.buckets).toBe(241);
    expect(output.notice).toBeNull();
  });

  test('120 buckets: no series_bucket_seconds', () => {
    const output = format(Array.from({ length: 120 }, () => 1));
    expect(output.series).toHaveLength(120);
    expect(output).not.toHaveProperty('series_bucket_seconds');
  });

  test('unsorted buckets are ordered by time', () => {
    const input = buckets([1, 2, 3]).toReversed();
    const output = JSON.parse(
      formatVelocityResult(
        {
          search: SEARCH,
          countedFrom: SEARCH.start_time,
          bucketSeconds: 30,
          total: 6,
          buckets: input,
        },
        ''
      )
    ) as VelocityOutput;
    expect(output.series.map(point => point.count)).toEqual([1, 2, 3]);
    expect(output.summary.first_non_zero).toEqual({ time: timeAt(0), count: 1 });
  });

  test('a total that differs from the bucket sum is kept and explained', () => {
    const output = format([1, 2], 5);
    expect(output.summary.total).toBe(5);
    expect(output.notice).toBe(
      "SWO reported a total of 5, but the buckets add up to 3. total is SWO's count for the window; the buckets show when events happened."
    );
  });

  const LATE_START =
    'SWO counted from 2026-11-03T12:00:07Z, not from the requested start_time 2026-11-03T12:00:00Z. Earlier events are not included in total or series.';

  test('a later start than requested is reported', () => {
    const output = format([1, 2], 3, '2026-11-03T12:00:07Z');
    expect(output.notice).toBe(LATE_START);
    expect(output.search.start_time).toBe('2026-11-03T12:00:00Z');
  });

  test.each([
    ['an equal start', '2026-11-03T12:00:00Z'],
    ['an earlier start', '2026-11-03T11:59:30Z'],
  ])('%s has no notice', (_name, countedFrom) => {
    expect(format([1, 2], 3, countedFrom).notice).toBeNull();
  });

  test('a later start is reported before the other notices', () => {
    expect(format([1, 2], 5, '2026-11-03T12:00:07Z').notice).toMatch(
      `${LATE_START} SWO reported a total of 5`
    );
    expect(format([0, 0], 0, '2026-11-03T12:00:07Z').notice).toMatch(
      `${LATE_START} No events matched between 2026-11-03T12:00:07Z and 2026-11-04T12:00:00Z.`
    );
  });

  test('a later start without buckets gives only the no-match notice', () => {
    expect(format([], 0, '2026-11-04T12:00:00Z').notice).toMatch(/^No events matched between/);
  });

  test('zero total gives the no-match notice', () => {
    expect(format([0, 0]).notice).toBe(
      'No events matched between 2026-11-03T12:00:00Z and 2026-11-04T12:00:00Z. Try a wider time range, removing group/entity_id, or a simpler query. Malformed queries return no results instead of an error; see get_search_syntax.'
    );
  });
});

describe('parseVelocityArgs', () => {
  const now = () => FIXED_NOW;

  test('no arguments is the usage guide', () => {
    expect(parseVelocityArgs({}, now)).toEqual({ kind: 'usage' });
    expect(parseVelocityArgs(undefined, now)).toEqual({ kind: 'usage' });
  });

  test('exactly 45 days is accepted', () => {
    expect(parseVelocityArgs({ start_time: '-45d' }, now)).toEqual({
      kind: 'count',
      filter: {
        query: '',
        start_time: '2026-09-20T12:00:00Z',
        end_time: '2026-11-04T12:00:00Z',
        group: null,
        entity_id: null,
      },
    });
  });

  test('more than 45 days is rejected', () => {
    let error: unknown;
    try {
      parseVelocityArgs({ start_time: '2026-09-20T11:59:59Z' }, now);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ToolError);
    expect((error as ToolError).code).toBe('invalid_argument');
  });
});

describe('normalizeApiTime', () => {
  test.each<[string, string | null]>([
    ['2026-12-18T11:37:30Z', '2026-12-18T11:37:30Z'],
    ['2026-12-18T12:38:27.753243554Z', '2026-12-18T12:38:27.753Z'],
    ['2026-12-18T12:38:27.000000000Z', '2026-12-18T12:38:27Z'],
    ['2026-12-18T13:37:30+01:00', '2026-12-18T12:37:30Z'],
    ['not a time', null],
    ['-1h', null],
    ['now', null],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeApiTime(input)).toBe(expected);
  });
});
