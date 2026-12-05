import { describe, expect, it } from 'vitest';
import { findAbbreviation } from '../src/model/abbreviations';
import { isElementSymbol } from '../src/model/elements';

describe('label case carries meaning', () => {
  it('reads CO as the carbonyl group, Co as cobalt', () => {
    expect(isElementSymbol('CO')).toBe(false);
    expect(isElementSymbol('Co')).toBe(true);
    const co = findAbbreviation('CO');
    expect(co?.label).toBe('CO');
    expect(findAbbreviation('OC')?.label).toBe('CO');
  });
});
