import { describe, expect, it } from 'vitest';
import { CORE_VERSION } from './index';

describe('core placeholder', () => {
  it('exports a version', () => {
    expect(CORE_VERSION).toBe(1);
  });
});
