import { z } from 'zod';
import { ENTITY_ID_PATTERN, isValidSkipToken, MAX_SCOPE_LENGTH } from '../api/schema.js';
import { invalidSkipToken } from './errors.js';
import { MAX_TIME_LENGTH, resolveTimeRange } from './time.js';

export const ORDERS = ['newest_first', 'oldest_first'] as const;
export type Order = (typeof ORDERS)[number];

export const MAX_SKIP_TOKEN_LENGTH = 20_000;
export const MAX_QUERY_LENGTH = 4096;
export const MAX_LIMIT = 200;
export const QUERY_FORBIDDEN_CHARS = /[^\P{Cc}\t]|\p{Cs}/u;

const entityIdSchema = z.string().min(1).max(MAX_SCOPE_LENGTH).regex(ENTITY_ID_PATTERN);

const skipTokenSchema = z
  .object({
    v: z.literal(2),
    query: z
      .string()
      .max(MAX_QUERY_LENGTH)
      .refine(query => !QUERY_FORBIDDEN_CHARS.test(query)),
    start_time: z.string().max(MAX_TIME_LENGTH),
    end_time: z.string().max(MAX_TIME_LENGTH),
    group: z
      .string()
      .max(MAX_SCOPE_LENGTH)
      .refine(group => group.trim() !== '')
      .nullable(),
    entity_id: entityIdSchema.nullable(),
    resolved_entity_id: entityIdSchema.nullable(),
    order: z.enum(ORDERS),
    limit: z.number().int().min(1).max(MAX_LIMIT),
    after: z.string().refine(isValidSkipToken),
  })
  .refine(
    token =>
      (token.group === null || token.entity_id === null) &&
      (token.resolved_entity_id === null || token.group !== null)
  );

export type SkipToken = Omit<z.infer<typeof skipTokenSchema>, 'v'>;
export type SearchParams = Omit<SkipToken, 'after' | 'resolved_entity_id'>;

export function encodeSkipToken(token: SkipToken): string {
  const { query, start_time, end_time, group, entity_id, resolved_entity_id, order, limit, after } =
    token;
  const payload = {
    v: 2,
    query,
    start_time,
    end_time,
    group,
    entity_id,
    resolved_entity_id,
    order,
    limit,
    after,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeSkipToken(encoded: string): SkipToken {
  if (encoded.length > MAX_SKIP_TOKEN_LENGTH || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw invalidSkipToken();
  }
  try {
    const json: unknown = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    const {
      query,
      start_time,
      end_time,
      group,
      entity_id,
      resolved_entity_id,
      order,
      limit,
      after,
    } = skipTokenSchema.parse(json);
    const { startTime, endTime } = resolveTimeRange(start_time, end_time, null);
    return {
      query,
      start_time: startTime,
      end_time: endTime,
      group,
      entity_id,
      resolved_entity_id,
      order,
      limit,
      after,
    };
  } catch {
    throw invalidSkipToken();
  }
}
