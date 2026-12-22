import type { McpServer } from '@modelcontextprotocol/server';
import {
  LIST_LOG_SOURCES_DESCRIPTION,
  LOG_SOURCES_COMPLETE_NOTICE,
  logSourcesEmptyNotice,
} from '../guidance/instructions.js';
import { registerEntityListTool, type EntityListToolSpec } from './entityList.js';
import type { ToolDeps } from './shared.js';

const LIST_LOG_SOURCES: EntityListToolSpec = {
  tool: 'list_log_sources',
  title: 'List log sources',
  description: LIST_LOG_SOURCES_DESCRIPTION,
  type: 'LogSource',
  itemsKey: 'sources',
  notices: {
    empty: ({ name }) => logSourcesEmptyNotice(name),
    complete: LOG_SOURCES_COMPLETE_NOTICE,
  },
};

export function registerListLogSources(server: McpServer, deps: ToolDeps): void {
  registerEntityListTool(server, deps, LIST_LOG_SOURCES);
}
