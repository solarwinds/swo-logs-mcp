import { parseRetryAfter } from '../src/api/retryAfter.js';

let header!:
  | null
  | ''
  | '   '
  | '0'
  | '1.5'
  | ' 5 '
  | '6'
  | '0.0001'
  | '99999999999999999999'
  | '2026-12-21T12:00:00Z'
  | '2026-12-21T12:00:03Z'
  | '2026-12-21T13:00:00Z'
  | '2026-12-21T11:00:00Z';

let done = false;
let delay = 0;

export const step = () => {
  if (done) return;
  done = true;
  delay = parseRetryAfter(header, new Date('2026-12-21T12:00:00Z'));
};

export const bounded = () => delay >= 0 && delay <= 5000;
