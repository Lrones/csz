import { N_ } from '../i18n/i18n';

/**
 * Example drawings shown in Help → Examples. The files next to this module are ordinary .csz
 * files, built by test/examples.test.ts from SMILES with the app's own layout.
 */
export interface Example {
  key: string;
  title: string;
  description: string;
}

export const EXAMPLES: Example[] = [
  { key: 'reaction-scheme', title: N_('Reaction scheme'), description: N_('Two starting materials, an arrow with conditions above and below, compound numbers.') },
  { key: 'mechanism', title: N_('Mechanism'), description: N_('SN2 reaction with curved arrows from a lone pair and from a bond.') },
  { key: 'metal-complexes', title: N_('Metal complexes'), description: N_('Ferrocene (η⁵), Zeise’s anion (η²), cisplatin with dative bonds, Wilkinson’s catalyst.') },
  { key: 'stereochemistry', title: N_('Stereochemistry'), description: N_('Wedges and hashes with their CIP labels: (−)-menthol, (S)-alanine, E and Z double bonds.') },
  { key: 'colours', title: N_('Colours and styles'), description: N_('Element colours, half-coloured bonds and filled rings in the Angewandte Chemie style.') },
];

const files = import.meta.glob('./*.csz', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** The .csz text of an example. */
export function exampleCsz(key: string): string | undefined {
  return files[`./${key}.csz`];
}
