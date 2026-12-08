import { describe, expect, it } from 'vitest';

import { ADDON_ID } from './constants';

describe('constants', () => {
  it('uses the addon-storyfeedback id', () => {
    expect(ADDON_ID).toBe('addon-storyfeedback');
  });
});
