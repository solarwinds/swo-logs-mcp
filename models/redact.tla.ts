import { loadConfig } from '../src/config.js';
import { redact } from '../src/core/errors.js';

type RawToken =
  | 'd'
  | 'd]x-long-enough-token'
  | '[long-enough-token-x'
  | 'abcdefghijklmnop'
  | 'ab"cd\\efghijklmnop';
type Piece = 'token' | 'escaped' | 'head' | 'tail' | 'open' | 'close' | 'marker' | 'x';

let token!: RawToken;

const escape = (value: string) => JSON.stringify(value).slice(1, -1);

const render = (piece: Piece): string => {
  const half = Math.floor(token.length / 2);
  if (piece === 'token') return token;
  if (piece === 'escaped') return escape(token);
  if (piece === 'head') return token.slice(0, half);
  if (piece === 'tail') return token.slice(half);
  if (piece === 'open') return '[';
  if (piece === 'close') return ']';
  if (piece === 'marker') return '[redacted]';
  return 'x';
};

const accepts = (): boolean => {
  try {
    loadConfig({ SWO_API_TOKEN: token });
    return true;
  } catch {
    return false;
  }
};

let done = false;
let accepted = false;
let result = '';

export const step = (pieces: Piece[]) => {
  if (done) return;
  done = true;
  accepted = accepts();
  if (accepted) result = redact(pieces.map(render).join(''), token);
};

export const hidesToken = () => !accepted || !result.includes(token);
export const hidesEscaped = () => !accepted || !result.includes(escape(token));
export const idempotent = () => !accepted || redact(result, token) === result;
