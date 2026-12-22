import { z } from 'zod';
import {
  ENTITY_TYPE_PATTERN,
  isValidEntitySkipToken,
  isValidEntityType,
  MAX_SCOPE_LENGTH,
  type ApiEntity,
} from '../api/schema.js';
import type { Logger } from '../logger.js';
import {
  invalidArgument,
  invalidSkipToken,
  quoteValue,
  redact,
  toRedactedJson,
  truncate,
} from './errors.js';
import { QUERY_FORBIDDEN_CHARS } from './skipToken.js';
import {
  PAGING_ALIASES,
  parseLimit,
  readArgs,
  SKIP_TOKEN_EXAMPLE,
  typeName,
  type ArgNames,
} from './toolArgs.js';

export const MAX_ENTITY_LIMIT = 100;
export const MAX_ENTITY_NAME_LENGTH = MAX_SCOPE_LENGTH;
export const MAX_ENTITY_SKIP_TOKEN_LENGTH = 4096;

const DEFAULT_ENTITY_LIMIT = 100;
const RESPONSE_BUDGET_BYTES = 100_000;
const MAX_LABEL_LENGTH = 128;
const UNSAFE_LABEL_CHARS = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]+/gu;

export type EntityListSpec = {
  tool: string;
  type: string | null;
  itemsKey: string;
  notices: { empty: (params: EntityListParams) => string; complete: string };
};

export type EntityListParams = { type: string; name: string | null; limit: number };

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
const TYPE_EXAMPLE = 'Example: {"type":"Host","name":"web"}';
const LIMIT_EXAMPLE = 'Example: {"limit":50}';

const FIXES = {
  type: `use one entity type name from list_entity_types, such as Host or KubernetesPod. ${TYPE_EXAMPLE}`,
  limit: `use a whole number from 1 to ${MAX_ENTITY_LIMIT}. ${LIMIT_EXAMPLE}`,
  paging: `to get the next items, pass the skip_token value from the previous result as skip_token. ${SKIP_TOKEN_EXAMPLE}`,
};

const nameExample = (spec: EntityListSpec) => (spec.type === null ? TYPE_EXAMPLE : NAME_EXAMPLE);

const nameFix = (spec: EntityListSpec) =>
  `use a name or part of it, up to ${MAX_ENTITY_NAME_LENGTH} characters on one line, or omit name. ${nameExample(spec)}`;

function typeAliasFix(spec: EntityListSpec): [string[], string] {
  return spec.type === null
    ? [['types', 'entitytype', 'entitytypes', 'kind'], FIXES.type]
    : [
        ['type', 'types', 'entitytype', 'kind'],
        `${spec.tool} lists one entity type only; omit type. ${NAME_EXAMPLE}`,
      ];
}

function argNames(spec: EntityListSpec): ArgNames {
  const example = nameExample(spec);
  const examples = new Map([
    ...(spec.type === null ? [['type', TYPE_EXAMPLE] as const] : []),
    ['name', example],
    ['limit', LIMIT_EXAMPLE],
    ['skip_token', SKIP_TOKEN_EXAMPLE],
  ]);
  return {
    tool: spec.tool,
    examples,
    aliasFixes: [
      [PAGING_ALIASES, FIXES.paging],
      [
        ['host', 'hostname', 'displayname', 'filter', 'search', 'query', 'q', 'source', 'match'],
        `put the name or part of it in name. ${example}`,
      ],
      [
        ['pagesize', 'size', 'count', 'maxresults', 'max', 'searchlimit', 'top'],
        `use limit (1-${MAX_ENTITY_LIMIT}). ${LIMIT_EXAMPLE}`,
      ],
      typeAliasFix(spec),
      [
        ['id', 'ids', 'entityid', 'entityids'],
        `${spec.tool} has no id filter; use name. ${example}`,
      ],
    ],
    unknownFix: `the supported arguments are ${spec.type === null ? 'type, ' : ''}name, limit and skip_token. ${example}`,
  };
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
  type: z.string().regex(ENTITY_TYPE_PATTERN),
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
  if (spec.type !== null && token.type !== spec.type) throw invalid();
  return token;
}

function normalizeName(value: string): string | null {
  const name = value.trim();
  return name === '' ? null : name;
}

function parseName(value: unknown, spec: EntityListSpec): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string') {
    throw invalidArgument(`name must be a string, got ${typeName(value)}.`, nameFix(spec));
  }
  const name = normalizeName(value);
  if (name !== null && (name.length > MAX_ENTITY_NAME_LENGTH || QUERY_FORBIDDEN_CHARS.test(name))) {
    throw invalidArgument(`name ${quoteValue(value)} is not valid.`, nameFix(spec));
  }
  return name;
}

function parseType(value: unknown, spec: EntityListSpec): string {
  if (spec.type !== null) return spec.type;
  if (value === undefined) throw invalidArgument('type is required.', FIXES.type);
  if (typeof value !== 'string') {
    throw invalidArgument(`type must be a string, got ${typeName(value)}.`, FIXES.type);
  }
  const type = value.trim();
  if (!isValidEntityType(type)) {
    throw invalidArgument(`type ${quoteValue(value)} is not valid.`, FIXES.type);
  }
  return type;
}

function changedName(value: unknown, original: string | null): boolean {
  return value !== undefined && (typeof value !== 'string' || normalizeName(value) !== original);
}

function changedType(value: unknown, original: string): boolean {
  return (
    value !== undefined &&
    (typeof value !== 'string' || value.trim().toLowerCase() !== original.toLowerCase())
  );
}

const parseEntityLimit = (value: unknown) => parseLimit(value, MAX_ENTITY_LIMIT, FIXES.limit);

export function parseEntityListArgs(raw: unknown, spec: EntityListSpec): ParsedEntityListArgs {
  const args = readArgs(raw, argNames(spec));
  if (args.skip_token === undefined) {
    return {
      kind: 'list',
      params: {
        type: parseType(args.type, spec),
        name: parseName(args.name, spec),
        limit: args.limit === undefined ? DEFAULT_ENTITY_LIMIT : parseEntityLimit(args.limit),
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
    changedName(args.name, token.name) ||
    (spec.type === null && changedType(args.type, token.type));
  return {
    kind: 'continue',
    params: {
      type: token.type,
      name: token.name,
      limit: args.limit === undefined ? token.limit : parseEntityLimit(args.limit),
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
    notice = continued ? spec.notices.complete : spec.notices.empty(params);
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
          type: params.type,
          name: params.name,
          limit: params.limit,
          after: upstreamSkipToken,
        });
  const hasMore = skipToken !== null;
  const text = toRedactedJson(
    {
      [spec.itemsKey]: items,
      returned: items.length,
      has_more: hasMore,
      skip_token: skipToken,
      notice: buildNotice(input, items.length, hasMore),
    },
    token
  );
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > RESPONSE_BUDGET_BYTES) {
    logger.warn('entity list exceeds the response budget', { tool: spec.tool, bytes });
  }
  return text;
}
