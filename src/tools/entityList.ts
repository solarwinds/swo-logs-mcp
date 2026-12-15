import { fromJsonSchema, type JsonSchemaType, type McpServer } from '@modelcontextprotocol/server';
import {
  formatEntityList,
  MAX_ENTITY_LIMIT,
  MAX_ENTITY_NAME_LENGTH,
  MAX_ENTITY_SKIP_TOKEN_LENGTH,
  parseEntityListArgs,
  type EntityListSpec,
} from '../core/entityList.js';
import { toToolError, toToolResult } from '../core/errors.js';
import { passThrough, type ToolDeps } from './shared.js';

export type EntityListToolSpec = EntityListSpec & { title: string; description: string };

const ENTITY_LIST_INPUT_SCHEMA: JsonSchemaType = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: {
      type: 'string',
      maxLength: MAX_ENTITY_NAME_LENGTH,
      description:
        'Partial, case-insensitive name match; * matches any characters, ? one character. Omit to list all.',
    },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: MAX_ENTITY_LIMIT,
      description: 'Items fetched per call. Default 100.',
    },
    skip_token: {
      type: 'string',
      minLength: 1,
      maxLength: MAX_ENTITY_SKIP_TOKEN_LENGTH,
      description: 'skip_token from the previous result.',
    },
  },
};

async function listEntities(
  deps: ToolDeps,
  spec: EntityListToolSpec,
  args: unknown,
  signal: AbortSignal
) {
  try {
    const parsed = parseEntityListArgs(args, spec);
    const { params } = parsed;
    const page = await deps.client.listEntities(
      {
        type: spec.type,
        pageSize: params.limit,
        ...(params.name !== null && { name: params.name }),
        ...(parsed.kind === 'continue' && { skipToken: parsed.after }),
      },
      signal
    );
    const text = formatEntityList(
      {
        spec,
        params,
        entities: page.entities,
        upstreamSkipToken: page.skipToken,
        continued: parsed.kind === 'continue',
        changed: parsed.kind === 'continue' && parsed.changed,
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
    return toToolResult(spec.tool, toolError, deps.token);
  }
}

export function registerEntityListTool(
  server: McpServer,
  deps: ToolDeps,
  spec: EntityListToolSpec
): void {
  server.registerTool(
    spec.tool,
    {
      title: spec.title,
      description: spec.description,
      inputSchema: fromJsonSchema<Record<string, unknown>>(ENTITY_LIST_INPUT_SCHEMA, passThrough),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    (args, ctx) => listEntities(deps, spec, args, ctx.mcpReq.signal)
  );
}
