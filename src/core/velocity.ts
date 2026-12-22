import type { Velocity, VelocityBucket } from '../api/logsClient.js';
import { noMatchNotice } from '../guidance/instructions.js';
import { FILTER_ALIAS_FIXES, FILTER_EXAMPLES, parseFilter, type LogFilter } from './args.js';
import { invalidArgument, redact } from './errors.js';
import { PAGING_ALIASES, readArgs, type ArgNames } from './toolArgs.js';

export const MAX_SERIES_POINTS = 120;
export const MAX_VELOCITY_DAYS = 45;

const MAX_RANGE_MS = MAX_VELOCITY_DAYS * 86_400_000;
const WINDOW_EXAMPLE = 'Example: {"query":"error","start_time":"-1h"}';

const ARG_NAMES: ArgNames = {
  tool: 'analyze_log_velocity',
  examples: new Map(FILTER_EXAMPLES),
  aliasFixes: [
    [
      [
        ...PAGING_ALIASES,
        'order',
        'direction',
        'sort',
        'sortorder',
        'orderby',
        'limit',
        'pagesize',
        'size',
        'maxresults',
        'searchlimit',
        'max',
      ],
      `counts cover the whole window in one call, with no paging, order or limit; to zoom in, narrow start_time/end_time instead. ${WINDOW_EXAMPLE}`,
    ],
    [
      [
        'interval',
        'bucket',
        'buckets',
        'bucketsize',
        'bucketseconds',
        'step',
        'resolution',
        'granularity',
      ],
      `SWO picks the bucket size from the window length (bucket_seconds in the result); narrow start_time/end_time for finer buckets. ${WINDOW_EXAMPLE}`,
    ],
    ...FILTER_ALIAS_FIXES,
  ],
  unknownFix: `the supported arguments are query, start_time, end_time, group and entity_id. ${WINDOW_EXAMPLE}`,
};

export type ParsedVelocityArgs = { kind: 'usage' } | { kind: 'count'; filter: LogFilter };

export function parseVelocityArgs(raw: unknown, now: () => Date): ParsedVelocityArgs {
  const args = readArgs(raw, ARG_NAMES);
  if (Object.keys(args).length === 0) return { kind: 'usage' };
  const filter = parseFilter(args, now());
  if (Date.parse(filter.end_time) - Date.parse(filter.start_time) > MAX_RANGE_MS) {
    throw invalidArgument(
      `the time range from ${filter.start_time} to ${filter.end_time} is longer than ${MAX_VELOCITY_DAYS} days.`,
      `use a window of at most ${MAX_VELOCITY_DAYS} days, or count a longer period in several calls. Example: {"start_time":"-30d"}`
    );
  }
  return { kind: 'count', filter };
}

export type VelocitySummary = {
  total: number;
  buckets: number;
  peak: VelocityBucket | null;
  first_non_zero: VelocityBucket | null;
  last_non_zero: VelocityBucket | null;
};

export type VelocityOutput = {
  search: LogFilter;
  bucket_seconds: number;
  summary: VelocitySummary;
  series: VelocityBucket[];
  series_bucket_seconds?: number;
  notice: string | null;
};

export type VelocityResultInput = Velocity & { search: LogFilter };

export function summarize(buckets: VelocityBucket[], total: number): VelocitySummary {
  const nonZero = buckets.filter(bucket => bucket.count > 0);
  const peak = nonZero.reduce<VelocityBucket | null>(
    (best, bucket) => (best === null || bucket.count > best.count ? bucket : best),
    null
  );
  return {
    total,
    buckets: buckets.length,
    peak,
    first_non_zero: nonZero.at(0) ?? null,
    last_non_zero: nonZero.at(-1) ?? null,
  };
}

export function downsample(
  buckets: VelocityBucket[],
  maxPoints = MAX_SERIES_POINTS
): { series: VelocityBucket[]; factor: number } {
  if (buckets.length <= maxPoints) return { series: buckets, factor: 1 };
  const factor = Math.ceil(buckets.length / maxPoints);
  const series: VelocityBucket[] = [];
  for (let index = 0; index < buckets.length; index += factor) {
    const chunk = buckets.slice(index, index + factor);
    series.push({
      time: chunk[0]?.time ?? '',
      count: chunk.reduce((sum, bucket) => sum + bucket.count, 0),
    });
  }
  return { series, factor };
}

function buildNotice(input: VelocityResultInput, sum: number): string | null {
  const { search, countedFrom, total, buckets } = input;
  const notices: string[] = [];
  const startsLate = buckets.length > 0 && Date.parse(countedFrom) > Date.parse(search.start_time);
  if (startsLate) {
    notices.push(
      `SWO counted from ${countedFrom}, not from the requested start_time ${search.start_time}. Earlier events are not included in total or series.`
    );
  }
  if (total === 0 && sum === 0) {
    notices.push(noMatchNotice(startsLate ? countedFrom : search.start_time, search.end_time));
  } else if (total !== sum) {
    notices.push(
      `SWO reported a total of ${total}, but the buckets add up to ${sum}. total is SWO's count for the window; the buckets show when events happened.`
    );
  }
  return notices.length > 0 ? notices.join(' ') : null;
}

export function formatVelocityResult(input: VelocityResultInput, token: string): string {
  const { search, bucketSeconds, total } = input;
  const buckets = input.buckets.toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const sum = buckets.reduce((acc, bucket) => acc + bucket.count, 0);
  const { series, factor } = downsample(buckets);
  const output: VelocityOutput = {
    search,
    bucket_seconds: bucketSeconds,
    summary: summarize(buckets, total),
    series,
    ...(factor > 1 && { series_bucket_seconds: bucketSeconds * factor }),
    notice: buildNotice(input, sum),
  };
  return redact(JSON.stringify(output), token);
}
