import { invalidArgument, quoteValue } from './errors.js';

export const DEFAULT_START_TIME = '-24h';
export const DEFAULT_END_TIME = 'now';
export const MAX_TIME_LENGTH = 64;

const MIN_YEAR = 100;
const MAX_YEAR = 9999;

export type TimeField = 'start_time' | 'end_time';

const TIME_EXAMPLES = { start_time: '-2h', end_time: 'now' };

const UNIT_MS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
const RELATIVE = /^-(\d{1,6})([smhdw])$/;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;

function utc(parts: number[]): Date | null {
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0, ms = 0] = parts;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
  const valid =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second;
  return valid ? date : null;
}

function offsetMs(zone: string): number | null {
  if (zone === 'Z') return 0;
  const hours = Number(zone.slice(1, 3));
  const minutes = Number(zone.slice(4, 6));
  if (hours > 23 || minutes > 59) return null;
  return (zone.startsWith('-') ? -1 : 1) * (hours * 60 + minutes) * 60_000;
}

function parseAbsolute(value: string): Date | null {
  const dateOnly = DATE_ONLY.exec(value);
  if (dateOnly) return utc(dateOnly.slice(1).map(Number));
  const dateTime = DATE_TIME.exec(value);
  if (!dateTime) return null;
  const [, year, month, day, hour, minute, second = '0', fraction = '', zone = 'Z'] = dateTime;
  const local = utc([
    ...[year, month, day, hour, minute, second].map(Number),
    Number(fraction.padEnd(3, '0')),
  ]);
  const offset = offsetMs(zone);
  return local && offset !== null ? new Date(local.getTime() - offset) : null;
}

function parseRelative(value: string, now: Date): Date | null {
  if (value === 'now') return new Date(now.getTime());
  const match = RELATIVE.exec(value);
  if (!match) return null;
  const amount = Number(match[1]);
  if (amount < 1) return null;
  return new Date(now.getTime() - amount * UNIT_MS[match[2] as keyof typeof UNIT_MS]);
}

export function timeFix(field: TimeField): string {
  return `use ISO 8601 with zone (2026-11-03T13:00:00Z), a date (2026-11-03), relative (-15m, -2h, -7d) or now. Example: {"${field}":"${TIME_EXAMPLES[field]}"}`;
}

function resolve(raw: string, now: Date | null): Date | null {
  const value = raw.trim();
  if (value.length > MAX_TIME_LENGTH) return null;
  const date = parseAbsolute(value) ?? (now ? parseRelative(value, now) : null);
  const year = date?.getUTCFullYear() ?? 0;
  return year >= MIN_YEAR && year <= MAX_YEAR ? date : null;
}

export function parseTime(raw: string, field: TimeField, now: Date | null): Date {
  const date = resolve(raw, now);
  if (!date) throw invalidArgument(`${field} ${quoteValue(raw)} is not valid.`, timeFix(field));
  return date;
}

export function isAbsoluteTime(value: string): boolean {
  return resolve(value, null) !== null;
}

export function isValidTime(value: string, now: Date): boolean {
  return resolve(value, now) !== null;
}

export function formatUtc(date: Date): string {
  return date.toISOString().replace('.000Z', 'Z');
}

export function normalizeApiTime(value: string): string | null {
  const date = resolve(value.replace(/(\.\d{3})\d+/, '$1'), null);
  return date ? formatUtc(date) : null;
}

export function resolveTimeRange(
  start: string,
  end: string,
  now: Date | null
): { startTime: string; endTime: string } {
  const startDate = parseTime(start, 'start_time', now);
  const endDate = parseTime(end, 'end_time', now);
  if (startDate.getTime() >= endDate.getTime()) {
    throw invalidArgument(
      `start_time (${formatUtc(startDate)}) must be before end_time (${formatUtc(endDate)}).`,
      'use a start_time earlier than end_time. Example: {"start_time":"-2h","end_time":"-1h"}'
    );
  }
  return { startTime: formatUtc(startDate), endTime: formatUtc(endDate) };
}
