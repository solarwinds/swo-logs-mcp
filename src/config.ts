import { LOG_LEVELS, type LogLevel } from './logger.js';

export type Config = { token: string; baseUrl: string; logLevel: LogLevel };
export type Env = Record<string, string | undefined>;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const REGIONS = ['na-01', 'na-02', 'eu-01', 'ap-01'];
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const ALLOWED_PATHS = ['', '/', '/v1', '/v1/'];
const MIN_TOKEN_LENGTH = 16;

function parseToken(raw: string | undefined): string {
  const token = (raw ?? '').trim();
  if (token === '') throw new ConfigError('SWO_API_TOKEN is not set. See README.');
  if (/[\s\p{Cc}]/u.test(token)) {
    throw new ConfigError('SWO_API_TOKEN contains whitespace or control characters. See README.');
  }
  if (token.length < MIN_TOKEN_LENGTH || /[[\]]/.test(token)) {
    throw new ConfigError(
      `SWO_API_TOKEN must be at least ${MIN_TOKEN_LENGTH} characters without [ or ]. See README.`
    );
  }
  return token;
}

function parseApiUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError('SWO_API_URL is not a valid URL. See README.');
  }
  const loopbackHttp = url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname);
  if (url.protocol !== 'https:' && !loopbackHttp) {
    throw new ConfigError('SWO_API_URL must use https (http is allowed for loopback only).');
  }
  if (url.username !== '' || url.password !== '') {
    throw new ConfigError('SWO_API_URL must not contain credentials.');
  }
  if (url.search !== '' || url.hash !== '' || raw.includes('?') || raw.includes('#')) {
    throw new ConfigError('SWO_API_URL must not contain a query or hash.');
  }
  if (!ALLOWED_PATHS.includes(url.pathname)) {
    throw new ConfigError('SWO_API_URL must be an origin, optionally followed by /v1.');
  }
  return url.origin;
}

function parseRegion(raw: string): string {
  const region = raw.toLowerCase();
  if (!REGIONS.includes(region)) {
    throw new ConfigError(`SWO_REGION must be one of: ${REGIONS.join(', ')}.`);
  }
  return `https://api.${region}.cloud.solarwinds.com`;
}

function parseLogLevel(raw: string): LogLevel {
  const level = LOG_LEVELS.find(candidate => candidate === raw.toLowerCase());
  if (!level) {
    throw new ConfigError(`SWO_LOGS_MCP_LOG_LEVEL must be one of: ${LOG_LEVELS.join(', ')}.`);
  }
  return level;
}

export function loadConfig(env: Env): Config {
  const token = parseToken(env.SWO_API_TOKEN);
  const apiUrl = env.SWO_API_URL?.trim() ?? '';
  const region = env.SWO_REGION?.trim() ?? '';
  const logLevel = env.SWO_LOGS_MCP_LOG_LEVEL?.trim() ?? '';
  return {
    token,
    baseUrl: apiUrl !== '' ? parseApiUrl(apiUrl) : parseRegion(region === '' ? 'na-01' : region),
    logLevel: logLevel === '' ? 'info' : parseLogLevel(logLevel),
  };
}

export function configWarnings(env: Env): string[] {
  const both = (env.SWO_API_URL?.trim() ?? '') !== '' && (env.SWO_REGION?.trim() ?? '') !== '';
  return both ? ['SWO_API_URL is set, SWO_REGION is ignored'] : [];
}
