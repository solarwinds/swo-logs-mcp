import type { JsonSchemaType, jsonSchemaValidator } from '@modelcontextprotocol/server';
import type { LogsClient } from '../api/logsClient.js';
import { ENTITY_ID_PATTERN, MAX_SCOPE_LENGTH } from '../api/schema.js';
import { MAX_QUERY_LENGTH } from '../core/skipToken.js';
import { MAX_TIME_LENGTH } from '../core/time.js';
import { toToolError, toToolResult } from '../core/errors.js';
import type { Logger } from '../logger.js';

export type ToolDeps = { client: LogsClient; now: () => Date; logger: Logger; token: string };

export const passThrough: jsonSchemaValidator = {
  getValidator: () => input => ({ valid: true, data: input as never, errorMessage: undefined }),
};

export function toolErrorResult(deps: ToolDeps, tool: string, error: unknown) {
  const toolError = toToolError(error);
  if (toolError.code === 'internal_error') {
    deps.logger.error('unexpected error', {
      error: error instanceof Error ? (error.stack ?? error.message) : String(error),
    });
  }
  return toToolResult(tool, toolError, deps.token);
}

export function filterInputProperties(descriptions: {
  query: string;
  start_time: string;
}): Record<string, JsonSchemaType> {
  return {
    query: { type: 'string', maxLength: MAX_QUERY_LENGTH, description: descriptions.query },
    start_time: {
      type: 'string',
      maxLength: MAX_TIME_LENGTH,
      description: descriptions.start_time,
    },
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
      description: 'Exact entity ID, e.g. a log source id from list_log_sources.',
    },
  };
}
