import { describe, expect, test } from 'vitest';
import { ConfigError, configWarnings, loadConfig } from '../../src/config.js';
import { FAKE_TOKEN } from '../support/fixtures.js';

const env = (extra: Record<string, string> = {}) => ({ SWO_API_TOKEN: FAKE_TOKEN, ...extra });

describe('token', () => {
  test.each([
    ['missing', {}],
    ['empty', { SWO_API_TOKEN: '' }],
    ['blank', { SWO_API_TOKEN: '   ' }],
  ])('%s token is rejected', (_name, vars) => {
    expect(() => loadConfig(vars)).toThrow(ConfigError);
    expect(() => loadConfig(vars)).toThrow('SWO_API_TOKEN is not set. See README.');
  });

  test.each(['abc def', 'abc\tdef', 'abc\ndef', 'abc\u0000def', 'abc\u007fdef'])(
    'token with whitespace or control chars is rejected without echoing it',
    token => {
      let message = '';
      try {
        loadConfig({ SWO_API_TOKEN: token });
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigError);
        message = (error as Error).message;
      }
      expect(message).toContain('SWO_API_TOKEN');
      expect(message).not.toContain('abc');
    }
  );

  test('token is trimmed', () => {
    expect(loadConfig({ SWO_API_TOKEN: `  ${FAKE_TOKEN}\n` }).token).toBe(FAKE_TOKEN);
  });
});

describe('region', () => {
  test('defaults to na-01', () => {
    expect(loadConfig(env()).baseUrl).toBe('https://api.na-01.cloud.solarwinds.com');
  });

  test.each(['na-01', 'na-02', 'eu-01', 'ap-01'])('%s', region => {
    expect(loadConfig(env({ SWO_REGION: region })).baseUrl).toBe(
      `https://api.${region}.cloud.solarwinds.com`
    );
  });

  test('is case-insensitive', () => {
    expect(loadConfig(env({ SWO_REGION: 'EU-01' })).baseUrl).toBe(
      'https://api.eu-01.cloud.solarwinds.com'
    );
  });

  test('invalid region is rejected', () => {
    expect(() => loadConfig(env({ SWO_REGION: 'mars-01' }))).toThrow(ConfigError);
  });
});

describe('api url', () => {
  test('https is accepted and normalized to the origin', () => {
    expect(loadConfig(env({ SWO_API_URL: 'https://api.na-01.dev-ssp.solarwinds.com/' }))).toEqual({
      token: FAKE_TOKEN,
      baseUrl: 'https://api.na-01.dev-ssp.solarwinds.com',
      logLevel: 'info',
    });
  });

  test.each(['http://localhost:8080', 'http://127.0.0.1:8080', 'http://[::1]:8080'])(
    'http on loopback %s is accepted',
    url => {
      expect(loadConfig(env({ SWO_API_URL: url })).baseUrl).toBe(url);
    }
  );

  test.each(['http://api.example.com', 'http://localhost.example.com', 'ftp://localhost'])(
    'non-https %s is rejected',
    url => {
      expect(() => loadConfig(env({ SWO_API_URL: url }))).toThrow(ConfigError);
    }
  );

  test.each(['https://api.example.com/v1', 'https://api.example.com/v1/'])(
    '/v1 path is tolerated: %s',
    url => {
      expect(loadConfig(env({ SWO_API_URL: url })).baseUrl).toBe('https://api.example.com');
    }
  );

  test.each([
    'https://api.example.com/v1/logs',
    'https://api.example.com/v2',
    'https://api.example.com/api',
  ])('other path is rejected: %s', url => {
    expect(() => loadConfig(env({ SWO_API_URL: url }))).toThrow(ConfigError);
  });

  test.each([
    'https://user:secret@api.example.com',
    'https://user@api.example.com',
    'https://api.example.com/?a=b',
    'https://api.example.com/?',
    'https://api.example.com/#frag',
    'not a url',
  ])('credentials, query, hash or garbage are rejected without echo: %s', url => {
    let message = '';
    try {
      loadConfig(env({ SWO_API_URL: url }));
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      message = (error as Error).message;
    }
    expect(message).toContain('SWO_API_URL');
    expect(message).not.toContain('secret');
  });

  test('wins over region and yields a warning', () => {
    const vars = env({ SWO_API_URL: 'https://api.example.com', SWO_REGION: 'eu-01' });
    expect(loadConfig(vars).baseUrl).toBe('https://api.example.com');
    expect(configWarnings(vars)).toEqual(['SWO_API_URL is set, SWO_REGION is ignored']);
    expect(configWarnings(env({ SWO_REGION: 'eu-01' }))).toEqual([]);
  });
});

describe('log level', () => {
  test('defaults to info', () => {
    expect(loadConfig(env()).logLevel).toBe('info');
  });

  test.each(['error', 'warn', 'info', 'debug'] as const)('%s', level => {
    expect(loadConfig(env({ SWO_LOGS_MCP_LOG_LEVEL: level })).logLevel).toBe(level);
  });

  test('invalid level is rejected', () => {
    expect(() => loadConfig(env({ SWO_LOGS_MCP_LOG_LEVEL: 'verbose' }))).toThrow(ConfigError);
  });
});
