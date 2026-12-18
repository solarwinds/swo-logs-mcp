import { fromJsonSchema, type JsonSchemaType, type McpServer } from '@modelcontextprotocol/server';
import { formatVelocityResult, parseVelocityArgs } from '../core/velocity.js';
import {
  ANALYZE_LOG_VELOCITY_DESCRIPTION,
  ANALYZE_LOG_VELOCITY_USAGE,
} from '../guidance/instructions.js';
import { filterInputProperties, passThrough, toolErrorResult, type ToolDeps } from './shared.js';

const TOOL = 'analyze_log_velocity';

const ANALYZE_LOG_VELOCITY_INPUT_SCHEMA: JsonSchemaType = {
  type: 'object',
  additionalProperties: false,
  properties: filterInputProperties({
    query: 'SWO Logs search syntax. Empty counts all events.',
    start_time: 'Default -24h. At most 45 days before end_time.',
  }),
};

async function analyzeLogVelocity(deps: ToolDeps, args: unknown, signal: AbortSignal) {
  try {
    const parsed = parseVelocityArgs(args, deps.now);
    if (parsed.kind === 'usage') {
      return { content: [{ type: 'text' as const, text: ANALYZE_LOG_VELOCITY_USAGE }] };
    }
    const { filter } = parsed;
    const velocity = await deps.client.velocity(
      {
        filter: filter.query,
        startTime: filter.start_time,
        endTime: filter.end_time,
        ...(filter.group !== null && { group: filter.group }),
        ...(filter.entity_id !== null && { entityId: filter.entity_id }),
      },
      signal
    );
    const text = formatVelocityResult({ search: filter, ...velocity }, deps.token);
    return { content: [{ type: 'text' as const, text }] };
  } catch (error) {
    return toolErrorResult(deps, TOOL, error);
  }
}

export function registerAnalyzeLogVelocity(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    TOOL,
    {
      title: 'Count log events over time',
      description: ANALYZE_LOG_VELOCITY_DESCRIPTION,
      inputSchema: fromJsonSchema<Record<string, unknown>>(
        ANALYZE_LOG_VELOCITY_INPUT_SCHEMA,
        passThrough
      ),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    (args, ctx) => analyzeLogVelocity(deps, args, ctx.mcpReq.signal)
  );
}
