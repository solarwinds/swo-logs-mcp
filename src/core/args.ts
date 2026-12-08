import { ENTITY_ID_PATTERN, MAX_SCOPE_LENGTH } from '../api/schema.js';
import { invalidArgument, quoteValue, SKIP_TOKEN_FIX, truncate } from './errors.js';
import {
  decodeSkipToken,
  MAX_LIMIT,
  MAX_QUERY_LENGTH,
  ORDERS,
  QUERY_FORBIDDEN_CHARS,
  type Order,
  type SearchParams,
} from './skipToken.js';
import {
  DEFAULT_END_TIME,
  DEFAULT_START_TIME,
  formatUtc,
  isAbsoluteTime,
  isValidTime,
  parseTime,
  resolveTimeRange,
  timeFix,
  type TimeField,
} from './time.js';

type ParsedArgs =
  | { kind: 'usage' }
  | { kind: 'search'; search: SearchParams }
  | {
      kind: 'continue';
      search: SearchParams;
      after: string;
      resolvedEntityId: string | null;
      changed: boolean;
    };

const DEFAULT_LIMIT = 100;
const MAX_KEY_LENGTH = 100;

const QUERY_EXAMPLE = 'Example: {"query":"host:web-01 \\"connection refused\\""}';
const SKIP_TOKEN_EXAMPLE = 'Example: {"skip_token":"<skip_token from the previous result>"}';

const FIXES = {
  queryLength: `shorten the query or split the search. ${QUERY_EXAMPLE}`,
  query: `send the query on one line without control characters. ${QUERY_EXAMPLE}`,
  start_time: timeFix('start_time'),
  end_time: timeFix('end_time'),
  group: 'use a Log Group name of 1-256 characters, or omit group. Example: {"group":"production"}',
  entity_id:
    'use the exact entity ID (letters, digits, . _ : -), or use group with a Log Group name. Example: {"entity_id":"e-1234567890123456789"}',
  scope: 'set only one of them. Example: {"group":"production"}',
  order: 'use newest_first or oldest_first. Example: {"order":"oldest_first"}',
  limit: 'use a whole number from 1 to 200. Example: {"limit":50}',
  skip_token: `to get the next events, pass the skip_token value from the previous result as skip_token. ${SKIP_TOKEN_EXAMPLE}`,
};

const STRING_FIELDS = ['query', 'start_time', 'end_time', 'group', 'entity_id', 'order'] as const;
type StringField = (typeof STRING_FIELDS)[number];

const KNOWN_EXAMPLES = new Map([
  ['query', QUERY_EXAMPLE],
  ['start_time', 'Example: {"start_time":"-2h"}'],
  ['end_time', 'Example: {"end_time":"now"}'],
  ['group', 'Example: {"group":"production"}'],
  ['entity_id', 'Example: {"entity_id":"e-1234567890123456789"}'],
  ['order', 'Example: {"order":"oldest_first"}'],
  ['limit', 'Example: {"limit":50}'],
  ['skip_token', SKIP_TOKEN_EXAMPLE],
]);

const ALIAS_FIXES: [string[], string][] = [
  [
    [
      'cursor',
      'nextcursor',
      'skiptoken',
      'nexttoken',
      'pagetoken',
      'nextpage',
      'page',
      'offset',
      'after',
    ],
    FIXES.skip_token,
  ],
  [
    ['filter', 'q', 'search', 'text', 'message'],
    'put the search text in query. Example: {"query":"\\"connection refused\\"","start_time":"-1h"}',
  ],
  [
    ['host', 'hostname', 'program', 'app', 'service', 'severity', 'level'],
    'this is not a separate argument; filter inside query with host:, program: or severity:. Example: {"query":"host:web-01 severity:error","start_time":"-1h"}',
  ],
  [
    ['starttime', 'from', 'since', 'mintime', 'start'],
    'use start_time. Example: {"start_time":"-2h"}',
  ],
  [['endtime', 'to', 'until', 'maxtime', 'end'], 'use end_time. Example: {"end_time":"now"}'],
  [
    ['duration', 'timerange', 'range', 'window', 'last'],
    'use start_time with a relative value. Example: {"start_time":"-2h"}',
  ],
  [
    ['direction', 'sort', 'sortorder', 'orderby'],
    'use order with newest_first or oldest_first. Example: {"order":"newest_first"}',
  ],
  [
    ['pagesize', 'size', 'count', 'maxresults', 'searchlimit', 'max'],
    'use limit (1-200). Example: {"limit":50}',
  ],
  [
    ['entityid', 'entityids', 'entity'],
    'use entity_id with one exact entity ID. Example: {"entity_id":"e-1234567890123456789"}',
  ],
  [
    ['groupname', 'loggroup', 'groupid'],
    'use group with a Log Group name. Example: {"group":"production"}',
  ],
];

const UNKNOWN_FIX =
  'the supported arguments are query, start_time, end_time, group, entity_id, order, limit and skip_token. Example: {"query":"error","start_time":"-1h"}';

export const normalizeKey = (key: string) => key.toLowerCase().replace(/[_-]/g, '');

function unknownKeyFix(key: string): string {
  const normalized = normalizeKey(key);
  for (const [name, example] of KNOWN_EXAMPLES) {
    if (normalizeKey(name) === normalized) {
      return `argument names are lowercase with underscores; use ${name}. ${example}`;
    }
  }
  return ALIAS_FIXES.find(([aliases]) => aliases.includes(normalized))?.[1] ?? UNKNOWN_FIX;
}

export function typeName(value: unknown): string {
  return Array.isArray(value) ? 'array' : typeof value;
}

function parseLimit(value: unknown): number {
  const limit =
    typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value.trim()) : value;
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw invalidArgument(`limit ${quoteValue(value)} is not valid.`, FIXES.limit);
  }
  return limit;
}

function parseSearch(args: Record<string, unknown>, now: Date): SearchParams {
  const strings: Partial<Record<StringField, string>> = {};
  for (const field of STRING_FIELDS) {
    const value = args[field];
    if (value === undefined) continue;
    if (typeof value !== 'string') {
      throw invalidArgument(`${field} must be a string, got ${typeName(value)}.`, FIXES[field]);
    }
    strings[field] = value;
  }
  const { query = '', group, entity_id, order = 'newest_first' } = strings;
  if (query.length > MAX_QUERY_LENGTH) {
    throw invalidArgument(
      `query is too long (${query.length} characters, maximum ${MAX_QUERY_LENGTH}).`,
      FIXES.queryLength
    );
  }
  if (QUERY_FORBIDDEN_CHARS.test(query)) {
    throw invalidArgument(
      'query contains control characters (for example a line break).',
      FIXES.query
    );
  }
  const { startTime, endTime } = resolveTimeRange(
    strings.start_time ?? DEFAULT_START_TIME,
    strings.end_time ?? DEFAULT_END_TIME,
    now
  );
  if (group !== undefined && (group.trim() === '' || group.length > MAX_SCOPE_LENGTH)) {
    throw invalidArgument(`group ${quoteValue(group)} is not valid.`, FIXES.group);
  }
  if (
    entity_id !== undefined &&
    (entity_id.length > MAX_SCOPE_LENGTH || !ENTITY_ID_PATTERN.test(entity_id))
  ) {
    throw invalidArgument(`entity_id ${quoteValue(entity_id)} is not valid.`, FIXES.entity_id);
  }
  if (group !== undefined && entity_id !== undefined) {
    throw invalidArgument('group and entity_id cannot be used together.', FIXES.scope);
  }
  if (!ORDERS.includes(order as Order)) {
    throw invalidArgument(`order ${quoteValue(order)} is not valid.`, FIXES.order);
  }
  return {
    query,
    start_time: startTime,
    end_time: endTime,
    group: group ?? null,
    entity_id: entity_id ?? null,
    order: order as Order,
    limit: args.limit === undefined ? DEFAULT_LIMIT : parseLimit(args.limit),
  };
}

function isChanged(args: Record<string, unknown>, token: SearchParams, now: Date): boolean {
  const differs = (field: 'query' | 'group' | 'entity_id' | 'order') =>
    args[field] !== undefined && args[field] !== token[field];
  const timeDiffers = (field: TimeField) => {
    const value = args[field];
    if (typeof value !== 'string') return value !== undefined;
    if (isAbsoluteTime(value)) return formatUtc(parseTime(value, field, null)) !== token[field];
    return !isValidTime(value, now);
  };
  return (
    differs('query') ||
    differs('group') ||
    differs('entity_id') ||
    differs('order') ||
    timeDiffers('start_time') ||
    timeDiffers('end_time')
  );
}

export function parseArgs(raw: unknown, now: () => Date): ParsedArgs {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {};
  const unknown = Object.keys(source).find(key => !KNOWN_EXAMPLES.has(key));
  if (unknown !== undefined) {
    throw invalidArgument(
      `search_logs has no argument named ${JSON.stringify(truncate(unknown, MAX_KEY_LENGTH))}.`,
      unknownKeyFix(unknown)
    );
  }
  const args = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== null && value !== undefined)
  );
  if (Object.keys(args).length === 0) return { kind: 'usage' };
  const current = now();
  if (args.skip_token === undefined) return { kind: 'search', search: parseSearch(args, current) };
  if (typeof args.skip_token !== 'string') {
    throw invalidArgument(
      `skip_token must be a string, got ${typeName(args.skip_token)}.`,
      SKIP_TOKEN_FIX
    );
  }
  const {
    after,
    resolved_entity_id: resolvedEntityId,
    ...token
  } = decodeSkipToken(args.skip_token);
  const search = {
    ...token,
    limit: args.limit === undefined ? token.limit : parseLimit(args.limit),
  };
  return {
    kind: 'continue',
    search,
    after,
    resolvedEntityId,
    changed: isChanged(args, token, current),
  };
}
