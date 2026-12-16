import { describe, expect, it } from 'vitest';
import { BOND_GROUPS, BOND_GROUP_ORDER, BOND_ICONS, DEFAULT_LAST_BONDS, bondGroupOf, parseLastBonds, withLastBond } from '../src/editor/bond-tools';
import type { BondTool } from '../src/editor/sketch';

const ALL: BondTool[] = ['single', 'double', 'triple', 'wedge', 'hash', 'wavy', 'bold', 'dative', 'dashed', 'dotted'];

describe('bond tool groups', () => {
  it('puts every bond tool in exactly one group, with an icon', () => {
    const listed = BOND_GROUP_ORDER.flatMap((g) => BOND_GROUPS[g]);
    expect([...listed].sort()).toEqual([...ALL].sort());
    for (const t of ALL) expect(BOND_ICONS[t]).toContain('<svg');
  });
  it('groups order, stereo and other bonds', () => {
    expect(bondGroupOf('triple')).toBe('order');
    expect(bondGroupOf('hash')).toBe('stereo');
    expect(bondGroupOf('bold')).toBe('stereo');
    expect(bondGroupOf('dashed')).toBe('other');
  });
  it('remembers the last bond per group and ignores bad stored values', () => {
    expect(parseLastBonds(null)).toEqual(DEFAULT_LAST_BONDS);
    expect(parseLastBonds('not json')).toEqual(DEFAULT_LAST_BONDS);
    expect(parseLastBonds('{"order":"wedge","stereo":"wavy","other":"x"}')).toEqual({ order: 'single', stereo: 'wavy', other: 'dative' });
    const next = withLastBond(DEFAULT_LAST_BONDS, 'dotted');
    expect(next).toEqual({ order: 'single', stereo: 'wedge', other: 'dotted' });
    expect(parseLastBonds(JSON.stringify(next))).toEqual(next);
  });
});
