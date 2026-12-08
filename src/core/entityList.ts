import { z } from 'zod';
import {
  ENTITY_TYPES,
  isValidEntitySkipToken,
  MAX_SCOPE_LENGTH,
  type ApiEntity,
  type EntityType,
} from '../api/schema.js';
import type { Logger } from '../logger.js';
import { normalizeKey, typeName } from './args.js';
import { invalidArgument, invalidSkipToken, quoteValue, redact, truncate } from './errors.js';
import { QUERY_FORBIDDEN_CHARS } from './skipToken.js';

export const MAX_ENTITY_LIMIT = 100;
export const MAX_ENTITY_NAME_LENGTH = MAX_SCOPE_LENGTH;
export const MAX_ENTITY_SKIP_TOKEN_LENGTH = 4096;

const DEFAULT_ENTITY_LIMIT = 100;
const RESPONSE_BUDGET_BYTES = 100_000;
// Keeps a full page of MAX_ENTITY_LIMIT items under RESPONSE_BUDGET_BYTES even when every
// character takes 3 bytes, so a page never has to be cut and paging stays exact.
const MAX_LABEL_LENGTH = 128;
const MAX_KEY_LENGTH = 100;
const UNSAFE_LABEL_CHARS = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]+/gu;

export type EntityListSpec = {
  tool: string;
  type: EntityType;
  itemsKey: string;
  notices: { empty: (name: string | null) => string; complete: string };
};

export type EntityListParams = { name: string | null; limit: number };

export type ParsedEntityListArgs =
  | { kind: 'list'; params: EntityListParams }
  | { kind: 'continue'; params: EntityListParams; after: string; changed: boolean };

export type EntityListItem = {
  id: string;
  name: string;
  display_name?: string;
  last_seen: string | null;
  created: string | null;
};

export type EntityListResultInput = {
  spec: EntityListSpec;
  params: EntityListParams;
  entities: ApiEntity[];
  upstreamSkipToken: string | null;
  continued: boolean;
  changed: boolean;
};

const NAME_EXAMPLE = 'Example: {"name":"web"}';
const LIMIT_EXAMPLE = 'Example: {"limit":50}';
const SKIP_TOKEN_EXAMPLE = 'Example: {"skip_token":"<skip_token from the previous result>"}';

const KNOWN_EXAMPLES = new Map([
  ['name', NAME_EXAMPLE],
  ['limit', LIMIT_EXAMPLE],
  ['skip_token', SKIP_TOKEN_EXAMPLE],
]);

const FIXES = {
  name: `use a name or part of it, up to ${MAX_ENTITY_NAME_LENGTH} characters on one line, or omit name. ${NAME_EXAMPLE}`,
  limit: `use a whole number from 1 to ${MAX_ENTITY_LIMIT}. ${LIMIT_EXAMPLE}`,
  paging: `to get the next items, pass the skip_token value from the previous result as skip_token. ${SKIP_TOKEN_EXAMPLE}`,
};

function aliasFixes(tool: string): [string[], string][] {
  return [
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
      FIXES.paging,
    ],
    [
      ['host', 'hostname', 'displayname', 'filter', 'search', 'query', 'q', 'source', 'match'],
      `put the name or part of it in name. ${NAME_EXAMPLE}`,
    ],
    [
      ['pagesize', 'size', 'count', 'maxresults', 'max', 'searchlimit', 'top'],
      `use limit (1-${MAX_ENTITY_LIMIT}). ${LIMIT_EXAMPLE}`,
    ],
    [
      ['type', 'types', 'entitytype', 'kind'],
      `${tool} lists one entity type only; omit type. ${NAME_EXAMPLE}`,
    ],
    [['id', 'ids', 'entityid', 'entityids'], `${tool} has no id filter; use name. ${NAME_EXAMPLE}`],
  ];
}

function unknownKeyFix(key: string, tool: string): string {
  const normalized = normalizeKey(key);
  for (const [name, example] of KNOWN_EXAMPLES) {
    if (normalizeKey(name) === normalized) {
      return `argument names are lowercase with underscores; use ${name}. ${example}`;
    }
  }
  return (
    aliasFixes(tool).find(([aliases]) => aliases.includes(normalized))?.[1] ??
    `the supported arguments are name, limit and skip_token. ${NAME_EXAMPLE}`
  );
}

const skipTokenFix = (tool: string) =>
  `pass skip_token exactly as returned by the previous ${tool} result, or call ${tool} without skip_token to start from the beginning.`;

const nameSchema = z
  .string()
  .min(1)
  .max(MAX_ENTITY_NAME_LENGTH)
  .refine(name => !QUERY_FORBIDDEN_CHARS.test(name));

const skipTokenSchema = z.object({
  v: z.literal(1),
  type: z.enum(ENTITY_TYPES),
  name: nameSchema.nullable(),
  limit: z.number().int().min(1).max(MAX_ENTITY_LIMIT),
  after: z.string().refine(isValidEntitySkipToken),
});

type EntitySkipToken = Omit<z.infer<typeof skipTokenSchema>, 'v'>;

function encodeSkipToken({ type, name, limit, after }: EntitySkipToken): string {
  return Buffer.from(JSON.stringify({ v: 1, type, name, limit, after }), 'utf8').toString(
    'base64url'
  );
}

function decodeSkipToken(encoded: string, spec: EntityListSpec): EntitySkipToken {
  const invalid = () => invalidSkipToken(skipTokenFix(spec.tool));
  if (encoded.length > MAX_ENTITY_SKIP_TOKEN_LENGTH || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw invalid();
  }
  let token: EntitySkipToken;
  try {
    const json: unknown = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    const { type, name, limit, after } = skipTokenSchema.parse(json);
    token = { type, name, limit, after };
  } catch {
    throw invalid();
  }
  if (token.type !== spec.type) throw invalid();
  return token;
}

function normalizeName(value: string): string | null {
  const name = value.trim();
  return name === '' ? null : name;
}

function parseName(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string') {
    throw invalidArgument(`name must be a string, got ${typeName(value)}.`, FIXES.name);
  }
  const name = normalizeName(value);
  if (name !== null && (name.length > MAX_ENTITY_NAME_LENGTH || QUERY_FORBIDDEN_CHARS.test(name))) {
    throw invalidArgument(`name ${quoteValue(value)} is not valid.`, FIXES.name);
  }
  return name;
}

function parseLimit(value: unknown): number {
  const limit =
    typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value.trim()) : value;
  if (
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_ENTITY_LIMIT
  ) {
    throw invalidArgument(`limit ${quoteValue(value)} is not valid.`, FIXES.limit);
  }
  return limit;
}

export function parseEntityListArgs(raw: unknown, spec: EntityListSpec): ParsedEntityListArgs {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {};
  const unknown = Object.keys(source).find(key => !KNOWN_EXAMPLES.has(key));
  if (unknown !== undefined) {
    throw invalidArgument(
      `${spec.tool} has no argument named ${JSON.stringify(truncate(unknown, MAX_KEY_LENGTH))}.`,
      unknownKeyFix(unknown, spec.tool)
    );
  }
  const args = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== null && value !== undefined)
  );
  if (args.skip_token === undefined) {
    return {
      kind: 'list',
      params: {
        name: parseName(args.name),
        limit: args.limit === undefined ? DEFAULT_ENTITY_LIMIT : parseLimit(args.limit),
      },
    };
  }
  if (typeof args.skip_token !== 'string') {
    throw invalidArgument(
      `skip_token must be a string, got ${typeName(args.skip_token)}.`,
      skipTokenFix(spec.tool)
    );
  }
  const token = decodeSkipToken(args.skip_token, spec);
  const changed =
    args.name !== undefined &&
    (typeof args.name !== 'string' || normalizeName(args.name) !== token.name);
  return {
    kind: 'continue',
    params: {
      name: token.name,
      limit: args.limit === undefined ? token.limit : parseLimit(args.limit),
    },
    after: token.after,
    changed,
  };
}

function cleanLabel(text: string, token: string): string {
  return truncate(redact(text, token).replace(UNSAFE_LABEL_CHARS, ' ').trim(), MAX_LABEL_LENGTH);
}

function toItem(entity: ApiEntity, token: string): EntityListItem {
  const name = cleanLabel(entity.name, token);
  const displayName = cleanLabel(entity.displayName ?? '', token);
  return {
    id: entity.id,
    name,
    ...(displayName !== '' && displayName !== name && { display_name: displayName }),
    last_seen: entity.lastSeenTime,
    created: entity.createdTime,
  };
}

function buildNotice(input: EntityListResultInput, returned: number, hasMore: boolean) {
  const { spec, params, continued, changed } = input;
  let notice: string | null = null;
  if (returned === 0 && !hasMore) {
    notice = continued ? spec.notices.complete : spec.notices.empty(params.name);
  } else if (returned === 0) {
    notice = 'This page is empty, but more may exist. Pass skip_token to continue.';
  }
  if (!changed) return notice;
  const changedNotice = `skip_token continues the original listing; changed parameters were ignored. To change the listing, call ${spec.tool} without skip_token.`;
  return notice === null ? changedNotice : `${changedNotice} ${notice}`;
}

export function formatEntityList(
  input: EntityListResultInput,
  token: string,
  logger: Logger
): string {
  const { spec, params, entities, upstreamSkipToken } = input;
  const items = entities.map(entity => toItem(entity, token));
  const skipToken =
    upstreamSkipToken === null
      ? null
      : encodeSkipToken({
          type: spec.type,
          name: params.name,
          limit: params.limit,
          after: upstreamSkipToken,
        });
  const hasMore = skipToken !== null;
  const text = redact(
    JSON.stringify({
      [spec.itemsKey]: items,
      returned: items.length,
      has_more: hasMore,
      skip_token: skipToken,
      notice: buildNotice(input, items.length, hasMore),
    }),
    token
  );
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > RESPONSE_BUDGET_BYTES) {
    logger.warn('entity list exceeds the response budget', { tool: spec.tool, bytes });
  }
  return text;
}
