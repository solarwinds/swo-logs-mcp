import { describe, expect, test } from 'vitest';
import { ToolError } from '../../src/core/errors.js';
import { formatUtc, parseTime, resolveTimeRange } from '../../src/core/time.js';
import { FIXED_NOW } from '../support/fixtures.js';

const START_FIX =
  'use ISO 8601 with zone (2026-11-03T13:00:00Z), a date (2026-11-03), relative (-15m, -2h, -7d) or now. Example: {"start_time":"-2h"}';
const RANGE_FIX =
  'use a start_time earlier than end_time. Example: {"start_time":"-2h","end_time":"-1h"}';

const ACCEPTED: Array<[string, string]> = [
  ['now', '2026-11-04T12:00:00Z'],
  ['  now  ', '2026-11-04T12:00:00Z'],
  ['-30s', '2026-11-04T11:59:30Z'],
  ['-15m', '2026-11-04T11:45:00Z'],
  ['-2h', '2026-11-04T10:00:00Z'],
  ['-7d', '2026-10-28T12:00:00Z'],
  ['-1w', '2026-10-28T12:00:00Z'],
  ['2026-11-03T13:00Z', '2026-11-03T13:00:00Z'],
  ['2026-11-03T13:00:05.25Z', '2026-11-03T13:00:05.250Z'],
  ['2026-11-03T14:00:00+01:00', '2026-11-03T13:00:00Z'],
  ['2026-11-03T08:30:00-05:30', '2026-11-03T14:00:00Z'],
  ['2026-11-03', '2026-11-03T00:00:00Z'],
  ['2028-02-29', '2028-02-29T00:00:00Z'],
];

const REJECTED = [
  '',
  'yesterday',
  '15m',
  '-0m',
  '-1.5h',
  '2026-11-03T13:00:00',
  '2026-11-03 13:00:00Z',
  '2026-11-03T13:00:00+0100',
  '2026-11-03T24:00:00Z',
  '2026-02-30',
  '1762174800',
  '-999999d',
  '0099-12-31',
];

function expectInvalid(run: () => unknown): ToolError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError);
    expect((error as ToolError).code).toBe('invalid_argument');
    return error as ToolError;
  }
  throw new Error('expected invalid_argument');
}

describe('parseTime', () => {
  test.each(ACCEPTED)('%s → %s', (input, expected) => {
    expect(formatUtc(parseTime(input, 'start_time', FIXED_NOW))).toBe(expected);
  });

  test.each(REJECTED)('rejects "%s"', input => {
    const error = expectInvalid(() => parseTime(input, 'start_time', FIXED_NOW));
    expect(error.message).toBe(`start_time ${JSON.stringify(input)} is not valid.`);
    expect(error.fix).toBe(START_FIX);
  });

  test('relative forms are rejected when only absolute times are allowed', () => {
    expectInvalid(() => parseTime('now', 'start_time', null));
    expectInvalid(() => parseTime('-1h', 'end_time', null));
    expect(formatUtc(parseTime('2026-11-03', 'start_time', null))).toBe('2026-11-03T00:00:00Z');
  });
});

describe('resolveTimeRange', () => {
  test('defaults resolve against the injected clock', () => {
    expect(resolveTimeRange('-24h', 'now', FIXED_NOW)).toEqual({
      startTime: '2026-11-03T12:00:00Z',
      endTime: '2026-11-04T12:00:00Z',
    });
  });

  test.each([
    ['now', 'now', '2026-11-04T12:00:00Z', '2026-11-04T12:00:00Z'],
    ['-1h', '-2h', '2026-11-04T11:00:00Z', '2026-11-04T10:00:00Z'],
    ['2026-11-04', '2026-11-03', '2026-11-04T00:00:00Z', '2026-11-03T00:00:00Z'],
  ])('start %s >= end %s is rejected', (start, end, startUtc, endUtc) => {
    const error = expectInvalid(() => resolveTimeRange(start, end, FIXED_NOW));
    expect(error.message).toBe(`start_time (${startUtc}) must be before end_time (${endUtc}).`);
    expect(error.fix).toBe(RANGE_FIX);
  });
});
