import type { McpServer } from '@modelcontextprotocol/server';
import { formatEntityTypes } from '../core/entityTypes.js';
import { LIST_ENTITY_TYPES_DESCRIPTION } from '../guidance/instructions.js';
import { toolErrorResult, type ToolDeps } from './shared.js';

const TOOL = 'list_entity_types';

async function listEntityTypes(deps: ToolDeps, signal: AbortSignal) {
  try {
    const { types, skipped } = await deps.client.listEntityTypes(signal);
    const text = formatEntityTypes(types, skipped, deps.token);
    return { content: [{ type: 'text' as const, text }] };
  } catch (error) {
    return toolErrorResult(deps, TOOL, error);
  }
}

export function registerListEntityTypes(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    TOOL,
    {
      title: 'List entity types',
      description: LIST_ENTITY_TYPES_DESCRIPTION,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ctx => listEntityTypes(deps, ctx.mcpReq.signal)
  );
}
