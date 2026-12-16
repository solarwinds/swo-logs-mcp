import type { jsonSchemaValidator } from '@modelcontextprotocol/server';
import type { LogsClient } from '../api/logsClient.js';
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
