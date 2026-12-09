import {
  fromJsonSchema,
  type JsonSchemaType,
  type jsonSchemaValidator,
  type McpServer,
} from '@modelcontextprotocol/server';
import type { LogsClient } from '../api/logsClient.js';
import { ENTITY_ID_PATTERN, MAX_SCOPE_LENGTH } from '../api/schema.js';
import { parseArgs } from '../core/args.js';
import { toToolError, toToolResult } from '../core/errors.js';
import { formatSearchResult } from '../core/format.js';
import { MAX_LIMIT, MAX_QUERY_LENGTH, MAX_SKIP_TOKEN_LENGTH, ORDERS } from '../core/skipToken.js';
import { MAX_TIME_LENGTH } from '../core/time.js';
import { SEARCH_LOGS_DESCRIPTION, SEARCH_LOGS_USAGE } from '../guidance/instructions.js';
import type { Logger } from '../logger.js';

type ToolDeps = { client: LogsClient; now: () => Date; logger: Logger; token: string };

const SEARCH_LOGS_INPUT_SCHEMA: JsonSchemaType = {
  type: 'object',
  additionalProperties: false,
  properties: {
    query: {
      type: 'string',
      maxLength: MAX_QUERY_LENGTH,
      description: 'SWO Logs search syntax. Empty matches all events.',
    },
    start_time: { type: 'string', maxLength: MAX_TIME_LENGTH, description: 'Default -24h.' },
    end_time: { type: 'string', maxLength: MAX_TIME_LENGTH, description: 'Default now.' },
    group: {
      type: 'string',
      minLength: 1,
      maxLength: MAX_SCOPE_LENGTH,
      description: 'Log Group name, partial match.',
    },
    entity_id: {
      type: 'string',
      minLength: 1,
      maxLength: MAX_SCOPE_LENGTH,
      pattern: ENTITY_ID_PATTERN.source,
    },
    order: {
      type: 'string',
      enum: [...ORDERS],
      description: 'Default newest_first.',
    },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: MAX_LIMIT,
      description: 'Events fetched per call. Default 100.',
    },
    skip_token: {
      type: 'string',
      minLength: 1,
      maxLength: MAX_SKIP_TOKEN_LENGTH,
      description: 'skip_token from the previous result.',
    },
  },
};

const passThrough: jsonSchemaValidator = {
  getValidator: () => input => ({ valid: true, data: input as never, errorMessage: undefined }),
};

async function searchLogs(deps: ToolDeps, args: unknown, signal: AbortSignal) {
  try {
    const parsed = parseArgs(args, deps.now);
    if (parsed.kind === 'usage')
      return { content: [{ type: 'text' as const, text: SEARCH_LOGS_USAGE }] };
    const { search } = parsed;
    const resolvedEntityId = parsed.kind === 'continue' ? parsed.resolvedEntityId : null;
    const entityId = resolvedEntityId ?? search.entity_id;
    const page = await deps.client.search(
      {
        filter: search.query,
        startTime: search.start_time,
        endTime: search.end_time,
        direction: search.order === 'newest_first' ? 'backward' : 'forward',
        pageSize: search.limit,
        ...(search.group !== null && { group: search.group }),
        ...(entityId !== null && { entityId }),
        ...(parsed.kind === 'continue' && { skipToken: parsed.after }),
      },
      signal
    );
    const text = formatSearchResult(
      {
        search,
        events: page.events,
        nextPage: page.nextPage,
        resolvedEntityId,
        changed: parsed.kind === 'continue' && parsed.changed,
        continued: parsed.kind === 'continue',
      },
      deps.token,
      deps.logger
    );
    return { content: [{ type: 'text' as const, text }] };
  } catch (error) {
    const toolError = toToolError(error);
    if (toolError.code === 'internal_error') {
      deps.logger.error('unexpected error', {
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
      });
    }
    return toToolResult('search_logs', toolError, deps.token);
  }
}

export function registerSearchLogs(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'search_logs',
    {
      title: 'Search logs',
      description: SEARCH_LOGS_DESCRIPTION,
      inputSchema: fromJsonSchema<Record<string, unknown>>(SEARCH_LOGS_INPUT_SCHEMA, passThrough),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    (args, ctx) => searchLogs(deps, args, ctx.mcpReq.signal)
  );
}
