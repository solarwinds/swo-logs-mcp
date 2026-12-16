import { invalidArgument, quoteValue, truncate } from './errors.js';

const MAX_KEY_LENGTH = 100;

export const SKIP_TOKEN_EXAMPLE = 'Example: {"skip_token":"<skip_token from the previous result>"}';

export const PAGING_ALIASES = [
  'cursor',
  'nextcursor',
  'skiptoken',
  'nexttoken',
  'pagetoken',
  'nextpage',
  'page',
  'offset',
  'after',
];

export type ArgNames = {
  tool: string;
  examples: Map<string, string>;
  aliasFixes: [string[], string][];
  unknownFix: string;
};

const normalizeKey = (key: string) => key.toLowerCase().replace(/[_-]/g, '');

function unknownKeyFix(key: string, names: ArgNames): string {
  const normalized = normalizeKey(key);
  for (const [name, example] of names.examples) {
    if (normalizeKey(name) === normalized) {
      return `argument names are lowercase with underscores; use ${name}. ${example}`;
    }
  }
  return (
    names.aliasFixes.find(([aliases]) => aliases.includes(normalized))?.[1] ?? names.unknownFix
  );
}

export function typeName(value: unknown): string {
  return Array.isArray(value) ? 'array' : typeof value;
}

export function readArgs(raw: unknown, names: ArgNames): Record<string, unknown> {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {};
  const unknown = Object.keys(source).find(key => !names.examples.has(key));
  if (unknown !== undefined) {
    throw invalidArgument(
      `${names.tool} has no argument named ${JSON.stringify(truncate(unknown, MAX_KEY_LENGTH))}.`,
      unknownKeyFix(unknown, names)
    );
  }
  return Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== null && value !== undefined)
  );
}

export function parseLimit(value: unknown, max: number, fix: string): number {
  const limit =
    typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value.trim()) : value;
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > max) {
    throw invalidArgument(`limit ${quoteValue(value)} is not valid.`, fix);
  }
  return limit;
}
