#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { ConfigError, configWarnings, loadConfig, type Config } from './config.js';
import { createLogger } from './logger.js';
import { createServer } from './server.js';
import { VERSION } from './version.js';

function readConfig(): Config | null {
  try {
    return loadConfig(process.env);
  } catch (error) {
    const reason = error instanceof ConfigError ? error.message : 'unexpected failure.';
    createLogger('error', '').error(`configuration error: ${reason}`);
    return null;
  }
}

const config = readConfig();
if (config === null) {
  process.exitCode = 1;
} else {
  const logger = createLogger(config.logLevel, config.token);
  for (const warning of configWarnings(process.env)) logger.warn(warning);
  logger.info(`swo-logs-mcp ${VERSION} starting, api=${config.baseUrl}`);
  const handle = serveStdio(() => createServer(config, { logger }), {
    onerror: error => logger.error('server error', { error: error.message }),
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      void handle.close().finally(() => process.exit(0));
    });
  }
}
