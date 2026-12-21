import { truncate } from '../src/core/errors.js';

type Piece = 'a' | '😀' | '\uD83D' | '\uDE00';

let cap!: 1 | 2 | 3 | 4 | 5 | 6;

const isHigh = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLow = (code: number) => code >= 0xdc00 && code <= 0xdfff;

const wellFormed = (value: string): boolean => {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (isLow(code)) return false;
    if (isHigh(code)) {
      if (i + 1 >= value.length || !isLow(value.charCodeAt(i + 1))) return false;
      i += 1;
    }
  }
  return true;
};

let done = false;
let text = '';
let result = '';

export const step = (pieces: Piece[]) => {
  if (done) return;
  done = true;
  text = pieces.join('');
  result = truncate(text, cap);
};

export const withinCap = () => !done || result.length <= cap;
export const isPrefix = () => !done || text.startsWith(result);
export const keepsShortText = () => text.length > cap || result === text;
export const dropsAtMostOne = () => text.length <= cap || result.length >= cap - 1;
export const keepsWellFormed = () => !wellFormed(text) || wellFormed(result);
