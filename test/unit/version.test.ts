import { expect, test } from 'vitest';
import { VERSION } from '../../src/version.js';

test('version comes from package.json', () => {
  expect(VERSION).toBe('0.3.1');
});
