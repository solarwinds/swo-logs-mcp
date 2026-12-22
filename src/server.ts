import { McpServer } from '@modelcontextprotocol/server';
import { createLogsClient, type LogsClientDeps } from './api/logsClient.js';
import type { Config } from './config.js';
import { INSTRUCTIONS } from './guidance/instructions.js';
import { createLogger } from './logger.js';
import { registerListEntities } from './tools/listEntities.js';
import { registerListEntityTypes } from './tools/listEntityTypes.js';
import { registerListLogSources } from './tools/listLogSources.js';
import { registerSearchLogs } from './tools/searchLogs.js';
import { registerSearchSyntax } from './tools/searchSyntax.js';
import { VERSION } from './version.js';

export type ServerDeps = Omit<LogsClientDeps, 'timeoutMs'>;

export function createServer(config: Config, deps: ServerDeps = {}): McpServer {
  const logger = deps.logger ?? createLogger(config.logLevel, config.token);
  const toolDeps = {
    client: createLogsClient(config, { ...deps, logger }),
    now: deps.now ?? (() => new Date()),
    logger,
    token: config.token,
  };
  const server = new McpServer(
    { name: 'swo-logs-mcp', title: 'SolarWinds Observability Logs', version: VERSION },
    { instructions: INSTRUCTIONS }
  );
  registerSearchLogs(server, toolDeps);
  registerListLogSources(server, toolDeps);
  registerListEntityTypes(server, toolDeps);
  registerListEntities(server, toolDeps);
  registerSearchSyntax(server);
  return server;
}
