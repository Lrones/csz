import type { BondTool } from './sketch';

/**
 * The bond tools in three groups, one tool-bar button each (like the arrow buttons):
 * bond order, stereo bonds and other bonds. A button shows the bond of its group used last;
 * a click picks it and opens the group's pop-up.
 */
export type BondGroup = 'order' | 'stereo' | 'other';
export const BOND_GROUPS: Record<BondGroup, readonly BondTool[]> = {
  order: ['single', 'double', 'triple'],
  stereo: ['wedge', 'hash', 'wavy', 'bold'],
  other: ['dative', 'dashed', 'dotted'],
};
export const BOND_GROUP_ORDER: readonly BondGroup[] = ['order', 'stereo', 'other'];
export const BOND_GROUP_TITLES: Record<BondGroup, string> = {
  order: 'Single, double and triple bonds',
  stereo: 'Stereo bonds: wedge, hashed wedge, wavy, bold',
  other: 'Other bonds: dative, dashed, dotted',
};
export const BOND_NAMES: Record<BondTool, string> = {
  single: 'Single',
  double: 'Double',
  triple: 'Triple',
  wedge: 'Wedge',
  hash: 'Hashed wedge',
  wavy: 'Wavy',
  bold: 'Bold',
  dative: 'Dative',
  dashed: 'Dashed',
  dotted: 'Dotted',
};
/** Longer descriptions for tooltips. */
export const BOND_TITLES: Record<BondTool, string> = {
  ...BOND_NAMES,
  wavy: 'Wavy (unknown configuration)',
  dative: 'Dative (donor → acceptor)',
  dashed: 'Dashed (hydrogen bond, partial bond)',
};

const svg = (inner: string) => `<svg class="bond-icon" viewBox="0 0 24 12" width="24" height="12" aria-hidden="true">${inner}</svg>`;
const hashLines = [0, 1, 2, 3, 4, 5, 6]
  .map((i) => {
    const x = 3 + 3 * i;
    const h = 0.7 + (i * 3.8) / 6;
    return `<line x1="${x}" y1="${(6 - h).toFixed(2)}" x2="${x}" y2="${(6 + h).toFixed(2)}" stroke-width="1.2" stroke-linecap="butt"/>`;
  })
  .join('');
/** Pictograms of the bond tools (tool bar, pop-ups and the bond menu). */
export const BOND_ICONS: Record<BondTool, string> = {
  single: svg('<line x1="3" y1="6" x2="21" y2="6"/>'),
  double: svg('<line x1="3" y1="4" x2="21" y2="4"/><line x1="3" y1="8" x2="21" y2="8"/>'),
  triple: svg('<line x1="3" y1="2.5" x2="21" y2="2.5"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="9.5" x2="21" y2="9.5"/>'),
  wedge: svg('<polygon points="3,5.3 21,1.5 21,10.5 3,6.7" fill="currentColor" stroke="none"/>'),
  hash: svg(hashLines),
  wavy: svg('<path d="M3 6 q1.5 -3.5 3 0 t3 0 t3 0 t3 0 t3 0 t3 0" fill="none"/>'),
  bold: svg('<line x1="3" y1="6" x2="21" y2="6" stroke-width="3.2" stroke-linecap="butt"/>'),
  dative: svg('<line x1="3" y1="6" x2="17" y2="6"/><polygon points="21,6 15.5,3.8 15.5,8.2" fill="currentColor" stroke="none"/>'),
  dashed: svg('<line x1="3" y1="6" x2="21" y2="6" stroke-linecap="butt" stroke-dasharray="3.6 3.6"/>'),
  dotted: svg('<line x1="3" y1="6" x2="21" y2="6" stroke-width="2" stroke-dasharray="0 3"/>'),
};

export function bondGroupOf(tool: BondTool): BondGroup {
  return BOND_GROUP_ORDER.find((g) => BOND_GROUPS[g].includes(tool)) ?? 'order';
}

export type LastBonds = Record<BondGroup, BondTool>;
export const DEFAULT_LAST_BONDS: LastBonds = { order: 'single', stereo: 'wedge', other: 'dative' };
export const LAST_BONDS_KEY = 'csz.bondGroups.v1';

/** Reads the last used bond of each group (stored JSON); anything unknown falls back to the default. */
export function parseLastBonds(raw: string | null | undefined): LastBonds {
  const out = { ...DEFAULT_LAST_BONDS };
  if (!raw) return out;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    for (const g of BOND_GROUP_ORDER) {
      const v = o?.[g];
      if (typeof v === 'string' && (BOND_GROUPS[g] as readonly string[]).includes(v)) out[g] = v as BondTool;
    }
  } catch {
    /* broken value: defaults */
  }
  return out;
}

/** The last bonds after picking `tool`: only its own group changes. */
export function withLastBond(last: LastBonds, tool: BondTool): LastBonds {
  return { ...last, [bondGroupOf(tool)]: tool };
}
