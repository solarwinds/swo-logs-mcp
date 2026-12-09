import { z } from 'zod';
import { ToolError } from '../core/errors.js';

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
