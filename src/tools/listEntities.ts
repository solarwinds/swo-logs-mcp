import type { McpServer } from '@modelcontextprotocol/server';
import {
  ENTITIES_COMPLETE_NOTICE,
  entitiesEmptyNotice,
  LIST_ENTITIES_DESCRIPTION,
} from '../guidance/instructions.js';
import { registerEntityListTool, type EntityListToolSpec } from './entityList.js';
import type { ToolDeps } from './shared.js';

const LIST_ENTITIES: EntityListToolSpec = {
  tool: 'list_entities',
  title: 'List entities',
  description: LIST_ENTITIES_DESCRIPTION,
  type: null,
  itemsKey: 'entities',
  notices: { empty: entitiesEmptyNotice, complete: ENTITIES_COMPLETE_NOTICE },
};

export function registerListEntities(server: McpServer, deps: ToolDeps): void {
  registerEntityListTool(server, deps, LIST_ENTITIES);
}
