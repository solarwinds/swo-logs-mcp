import { skipTokenAfterEvent, type ApiEvent, type ParsedNextPage } from '../api/schema.js';
import type { Logger } from '../logger.js';
import { redact, truncate } from './errors.js';
import { encodeSkipToken, type Order, type SearchParams } from './skipToken.js';

const RESPONSE_BUDGET_BYTES = 100_000;
const MAX_MESSAGE_CHARS = 4_000;
const MAX_LABEL_LENGTH = 256;

const CHANGED_PARAMETERS_NOTICE =
  'skip_token continues the original search; changed parameters were ignored. To change the search, call search_logs without skip_token.';

export type OutputEvent = {
  id: string;
  time: string;
  host: string;
  program?: string;
  severity?: string;
  message: string;
  message_truncated?: true;
  message_length?: number;
};

export type SearchOutput = {
  search: SearchParams;
  events: OutputEvent[];
  returned: number;
  fetched: number;
  omitted_for_size: number;
  messages_truncated: number;
  has_more: boolean;
  skip_token: string | null;
  notice: string | null;
};

export type SearchResultInput = {
  search: SearchParams;
  events: ApiEvent[];
  nextPage: ParsedNextPage | null;
  resolvedEntityId: string | null;
  changed: boolean;
  continued: boolean;
};

function sortEvents(events: ApiEvent[], order: Order): ApiEvent[] {
  const sign = order === 'newest_first' ? -1n : 1n;
  return events
    .map(event => ({ event, key: BigInt(event.id) * sign }))
    .sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? -1 : 1))
    .map(({ event }) => event);
}

function toOutputEvent(event: ApiEvent, token: string): OutputEvent {
  const label = (text: string) => truncate(redact(text, token), MAX_LABEL_LENGTH);
  const message = redact(event.message, token);
  return {
    id: event.id,
    time: label(event.time),
    host: label(event.hostname),
    ...(event.program !== '' && { program: label(event.program) }),
    ...(event.severity !== '' && { severity: label(event.severity) }),
    message: truncate(message, MAX_MESSAGE_CHARS),
    ...(message.length > MAX_MESSAGE_CHARS && {
      message_truncated: true as const,
      message_length: message.length,
    }),
  };
}

function buildNotice(
  output: Omit<SearchOutput, 'notice'>,
  changed: boolean,
  continued: boolean
): string | null {
  const { search, returned, fetched, has_more: hasMore } = output;
  let notice: string | null = null;
  if (returned < fetched) {
    notice = `Returned ${returned} of ${fetched} fetched events to stay under the 100 KB response limit. Pass skip_token to continue right after the last returned event.`;
  } else if (returned === 0 && !hasMore && continued) {
    notice = 'No more matching events; the search is complete.';
  } else if (returned === 0 && !hasMore) {
    notice = `No events matched between ${search.start_time} and ${search.end_time}. Try a wider time range, removing group/entity_id, or a simpler query. Malformed queries return no results instead of an error; see get_search_syntax.`;
  } else if (returned === 0) {
    notice =
      'No matching events in the part of the time range scanned so far; more of the range remains. Pass skip_token to keep scanning, or narrow the time range.';
    if (!continued) {
      notice +=
        ' If you expected matches, check the query syntax: malformed queries return no results instead of an error (see get_search_syntax).';
    }
  } else if (returned < search.limit && hasMore) {
    notice = 'Fewer events than limit; more may exist. Pass skip_token to check.';
  }
  if (!changed) return notice;
  return notice === null ? CHANGED_PARAMETERS_NOTICE : `${CHANGED_PARAMETERS_NOTICE} ${notice}`;
}

export function formatSearchResult(
  input: SearchResultInput,
  token: string,
  logger: Logger
): string {
  const { search, nextPage, changed, continued } = input;
  const events = sortEvents(input.events, search.order).map(event => toOutputEvent(event, token));
  const fetched = events.length;
  const resolvedEntityId =
    search.group === null ? null : (nextPage?.entityId ?? input.resolvedEntityId);
  const bytes = (text: string) => Buffer.byteLength(text, 'utf8');
  const serialize = (value: unknown) =>
    JSON.stringify(value, (key, field: unknown) =>
      typeof field === 'string' && key !== 'skip_token' ? redact(field, token) : field
    );

  const render = (count: number): string => {
    const returned = events.slice(0, count);
    const after =
      count < fetched ? skipTokenAfterEvent(returned[count - 1]?.id ?? '') : nextPage?.skipToken;
    const skipToken =
      after === undefined
        ? null
        : encodeSkipToken({ ...search, resolved_entity_id: resolvedEntityId, after });
    const output = {
      search,
      events: returned,
      returned: count,
      fetched,
      omitted_for_size: fetched - count,
      messages_truncated: returned.filter(event => event.message_truncated).length,
      has_more: skipToken !== null,
      skip_token: skipToken,
    };
    const result: SearchOutput = { ...output, notice: buildNotice(output, changed, continued) };
    return serialize(result);
  };

  let count = fetched;
  let text = render(count);
  if (fetched > 1 && bytes(text) > RESPONSE_BUDGET_BYTES) {
    count = 1;
    text = render(count);
    let used = bytes(text);
    while (count < fetched - 1) {
      const next = bytes(serialize(events[count])) + 1;
      if (used + next > RESPONSE_BUDGET_BYTES) break;
      used += next;
      count += 1;
    }
    if (count > 1) text = render(count);
    while (count > 1 && bytes(text) > RESPONSE_BUDGET_BYTES) {
      count -= 1;
      text = render(count);
    }
  }
  if (bytes(text) > RESPONSE_BUDGET_BYTES) {
    logger.warn('result exceeds the response budget with a single event', { bytes: bytes(text) });
  }
  return text;
}
