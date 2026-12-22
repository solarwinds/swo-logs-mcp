import { ENTITY_TYPES_EMPTY_NOTICE } from '../guidance/instructions.js';
import { redact } from './errors.js';

export type EntityTypesOutput = { types: string[]; returned: number; notice: string | null };

function skippedNotice(skipped: number): string {
  return skipped === 1
    ? '1 type name was left out because it contains unsupported characters.'
    : `${skipped} type names were left out because they contain unsupported characters.`;
}

function buildNotice(returned: number, skipped: number): string | null {
  const notices = [
    ...(returned === 0 ? [ENTITY_TYPES_EMPTY_NOTICE] : []),
    ...(skipped > 0 ? [skippedNotice(skipped)] : []),
  ];
  return notices.length === 0 ? null : notices.join(' ');
}

export function formatEntityTypes(types: string[], skipped: number, token: string): string {
  const output: EntityTypesOutput = {
    types,
    returned: types.length,
    notice: buildNotice(types.length, skipped),
  };
  return redact(JSON.stringify(output), token);
}
