import type { jsonSchemaValidator } from '@modelcontextprotocol/server';
import type { LogsClient } from '../api/logsClient.js';
import type { Logger } from '../logger.js';

export type ToolDeps = { client: LogsClient; now: () => Date; logger: Logger; token: string };

// Arguments are validated by the tool itself so that every mistake gets a plain-text error with a
// fix, instead of the SDK's generic schema validation error.
export const passThrough: jsonSchemaValidator = {
  getValidator: () => input => ({ valid: true, data: input as never, errorMessage: undefined }),
};
