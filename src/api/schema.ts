import { z } from 'zod';
import { ToolError } from '../core/errors.js';
import { normalizeApiTime } from '../core/time.js';

export const ENTITY_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;
export const MAX_SCOPE_LENGTH = 256;

const SKIP_TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const EVENT_ID_PATTERN = /^\d{1,20}$/;

const apiEventSchema = z.object({
  id: z
    .union([z.string(), z.number().refine(Number.isSafeInteger)])
    .transform(String)
    .pipe(z.string().regex(EVENT_ID_PATTERN)),
  time: z.string(),
  message: z.string().default(''),
  hostname: z.string().default(''),
  severity: z.string().default(''),
  program: z.string().default(''),
});

export const logsResponseSchema = z.object({
  logs: z.array(apiEventSchema),
  pageInfo: z.object({ nextPage: z.string().default('') }).default({ nextPage: '' }),
});

export type ApiEvent = z.infer<typeof apiEventSchema>;

const countSchema = z.number().int().nonnegative();

const apiTimeSchema = z.string().transform((value, ctx) => {
  const time = normalizeApiTime(value);
  if (time !== null) return time;
  ctx.addIssue({ code: 'custom', message: 'invalid time' });
  return z.NEVER;
});

export const velocityResponseSchema = z.object({
  startTime: apiTimeSchema,
  bucketSizeInSeconds: z.number().int().positive(),
  totalCount: countSchema,
  measurements: z.array(z.object({ time: apiTimeSchema, value: countSchema })),
});
export type ParsedNextPage = { skipToken: string; entityId?: string };

export const skipTokenAfterEvent = (eventId: string) =>
  Buffer.from(eventId, 'utf8').toString('base64url');

export function isValidSkipToken(token: string): boolean {
  return (
    SKIP_TOKEN_PATTERN.test(token) &&
    EVENT_ID_PATTERN.test(Buffer.from(token, 'base64url').toString('utf8'))
  );
}

function isValidEntityId(entityId: string): boolean {
  return entityId.length <= MAX_SCOPE_LENGTH && ENTITY_ID_PATTERN.test(entityId);
}

export function parseNextPage(nextPage: string): ParsedNextPage | null {
  if (nextPage === '') return null;
  const invalid = () =>
    new ToolError('upstream_error', 'the SWO API returned an unexpected response.');
  let params: URLSearchParams;
  try {
    params = new URL(nextPage, 'https://placeholder.invalid').searchParams;
  } catch {
    throw invalid();
  }
  const skipToken = params.get('skipToken') ?? '';
  const entityId = params.get('entityId') ?? '';
  if (!isValidSkipToken(skipToken)) throw invalid();
  if (entityId === '') return { skipToken };
  if (!isValidEntityId(entityId)) throw invalid();
  return { skipToken, entityId };
}

export const ENTITY_TYPES = ['LogSource'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

const ENTITY_SKIP_TOKEN_PATTERN = /^[A-Za-z0-9+/_-]{1,512}={0,2}$/;
const MAX_LISTED_ENTITY_ID_LENGTH = 64;
const ENTITY_TIME_PATTERN = /^[0-9TZ:.+-]{1,40}$/;

const nullableString = () =>
  z
    .string()
    .nullish()
    .transform(value => value ?? null);

const entityTime = z
  .string()
  .regex(ENTITY_TIME_PATTERN)
  .nullish()
  .transform(value => value ?? null)
  .catch(null);

const apiEntitySchema = z.object({
  id: z.string().max(MAX_LISTED_ENTITY_ID_LENGTH).regex(ENTITY_ID_PATTERN),
  type: z.string(),
  name: z
    .string()
    .nullish()
    .transform(value => value ?? ''),
  displayName: nullableString(),
  createdTime: entityTime,
  lastSeenTime: entityTime,
});

export type ApiEntity = z.infer<typeof apiEntitySchema>;

export const entitiesResponseSchema = (type: EntityType) =>
  z.object({
    entities: z.array(apiEntitySchema.refine(entity => entity.type === type)),
    pageInfo: z.object({ nextPage: z.string().default('') }).default({ nextPage: '' }),
  });

export const isValidEntitySkipToken = (token: string) => ENTITY_SKIP_TOKEN_PATTERN.test(token);

export function parseEntitiesNextPage(nextPage: string): string | null {
  if (nextPage === '') return null;
  const invalid = () =>
    new ToolError('upstream_error', 'the SWO API returned an unexpected response.');
  const raw = /[?&]skipToken=([^&#]*)/.exec(nextPage)?.[1] ?? '';
  let skipToken: string;
  try {
    skipToken = decodeURIComponent(raw);
  } catch {
    throw invalid();
  }
  if (!isValidEntitySkipToken(skipToken)) throw invalid();
  return skipToken;
}
