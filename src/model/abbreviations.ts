import { parseLabel, type ParsedLabel } from './label-parser';

/**
 * Group abbreviations (superatoms) as recommended for structure diagrams (IUPAC 2008,
 * "Graphical representation standards for chemical structure diagrams", GR-2.3: Me, Et, Pr,
 * iPr, Bu, tBu, Ph, Bn, Ac, Bz, Ts, Ms, Tf, Boc, Cbz, TMS, TBS...).
 *
 * smiles: the group with its attachment atom first (the atom bonded to the rest).
 * formula: composition of the group as a substituent (one H fewer than the free molecule);
 *   verified against RDKit in test/abbreviations.test.ts.
 * reversed: label as written when the bond comes from the right (OMe -> MeO, CO2Me -> MeO2C).
 */
export interface Abbreviation {
  label: string;
  smiles: string;
  formula: Record<string, number>;
  reversed?: string;
}

const f = (s: string): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [, el, n] of s.matchAll(/([A-Z][a-z]?)(\d*)/g)) out[el] = (out[el] ?? 0) + (n ? Number(n) : 1);
  return out;
};

export const ABBREVIATIONS: Abbreviation[] = [
  { label: 'Me', smiles: 'C', formula: f('CH3') },
  { label: 'Et', smiles: 'CC', formula: f('C2H5') },
  { label: 'Pr', smiles: 'CCC', formula: f('C3H7') },
  { label: 'iPr', smiles: 'C(C)C', formula: f('C3H7') },
  { label: 'Bu', smiles: 'CCCC', formula: f('C4H9') },
  { label: 'iBu', smiles: 'CC(C)C', formula: f('C4H9') },
  { label: 'sBu', smiles: 'C(C)CC', formula: f('C4H9') },
  { label: 'tBu', smiles: 'C(C)(C)C', formula: f('C4H9') },
  { label: 'Cy', smiles: 'C1CCCCC1', formula: f('C6H11') },
  { label: 'Ph', smiles: 'c1ccccc1', formula: f('C6H5') },
  { label: 'Bn', smiles: 'Cc1ccccc1', formula: f('C7H7') },
  { label: 'Ac', smiles: 'C(C)=O', formula: f('C2H3O'), reversed: 'Ac' },
  { label: 'Bz', smiles: 'C(=O)c1ccccc1', formula: f('C7H5O') },
  { label: 'Piv', smiles: 'C(=O)C(C)(C)C', formula: f('C5H9O') },
  { label: 'OMe', smiles: 'OC', formula: f('CH3O'), reversed: 'MeO' },
  { label: 'OEt', smiles: 'OCC', formula: f('C2H5O'), reversed: 'EtO' },
  { label: 'OPh', smiles: 'Oc1ccccc1', formula: f('C6H5O'), reversed: 'PhO' },
  { label: 'OAc', smiles: 'OC(C)=O', formula: f('C2H3O2'), reversed: 'AcO' },
  { label: 'OBn', smiles: 'OCc1ccccc1', formula: f('C7H7O'), reversed: 'BnO' },
  { label: 'OtBu', smiles: 'OC(C)(C)C', formula: f('C4H9O'), reversed: 'tBuO' },
  { label: 'CO2Me', smiles: 'C(=O)OC', formula: f('C2H3O2'), reversed: 'MeO2C' },
  { label: 'CO2Et', smiles: 'C(=O)OCC', formula: f('C3H5O2'), reversed: 'EtO2C' },
  { label: 'CO2H', smiles: 'C(=O)O', formula: f('CHO2'), reversed: 'HO2C' },
  { label: 'COOH', smiles: 'C(=O)O', formula: f('CHO2'), reversed: 'HOOC' },
  { label: 'CHO', smiles: 'C=O', formula: f('CHO'), reversed: 'OHC' },
  { label: 'CN', smiles: 'C#N', formula: f('CN'), reversed: 'NC' },
  // Carbonyl ligand (carbon monoxide, M–CO), bound through C.
  { label: 'CO', smiles: '[C]=O', formula: f('CO'), reversed: 'OC' },
  // Ligands and small groups written as one label (Leon 2026-12-15): the first letter is the
  // attachment atom, so NCS (isothiocyanato, N-bound) and SCN (thiocyanato, S-bound) differ.
  { label: 'NO', smiles: 'N=O', formula: f('NO'), reversed: 'ON' },
  { label: 'CS', smiles: '[C]=S', formula: f('CS'), reversed: 'SC' },
  { label: 'NC', smiles: '[N+]#[C-]', formula: f('CN'), reversed: 'CN' },
  { label: 'SCN', smiles: 'SC#N', formula: f('CNS'), reversed: 'NCS' },
  { label: 'NCS', smiles: 'N=C=S', formula: f('CNS'), reversed: 'SCN' },
  { label: 'OCN', smiles: 'OC#N', formula: f('CNO'), reversed: 'NCO' },
  { label: 'NCO', smiles: 'N=C=O', formula: f('CNO'), reversed: 'OCN' },
  { label: 'N3', smiles: 'N=[N+]=[N-]', formula: f('N3'), reversed: 'N3' },
  { label: 'NO2', smiles: '[N+](=O)[O-]', formula: f('NO2'), reversed: 'O2N' },
  { label: 'NMe2', smiles: 'N(C)C', formula: f('C2H6N'), reversed: 'Me2N' },
  { label: 'NHAc', smiles: 'NC(C)=O', formula: f('C2H4NO'), reversed: 'AcHN' },
  { label: 'NHBoc', smiles: 'NC(=O)OC(C)(C)C', formula: f('C5H10NO2'), reversed: 'BocHN' },
  { label: 'CF3', smiles: 'C(F)(F)F', formula: f('CF3'), reversed: 'F3C' },
  { label: 'Boc', smiles: 'C(=O)OC(C)(C)C', formula: f('C5H9O2') },
  { label: 'Cbz', smiles: 'C(=O)OCc1ccccc1', formula: f('C8H7O2') },
  { label: 'Fmoc', smiles: 'C(=O)OCC1c2ccccc2-c2ccccc21', formula: f('C15H11O2') },
  { label: 'Ts', smiles: 'S(=O)(=O)c1ccc(C)cc1', formula: f('C7H7O2S') },
  { label: 'Ms', smiles: 'S(=O)(=O)C', formula: f('CH3O2S') },
  { label: 'Tf', smiles: 'S(=O)(=O)C(F)(F)F', formula: f('CF3O2S') },
  { label: 'OTs', smiles: 'OS(=O)(=O)c1ccc(C)cc1', formula: f('C7H7O3S'), reversed: 'TsO' },
  { label: 'OMs', smiles: 'OS(=O)(=O)C', formula: f('CH3O3S'), reversed: 'MsO' },
  { label: 'OTf', smiles: 'OS(=O)(=O)C(F)(F)F', formula: f('CF3O3S'), reversed: 'TfO' },
  { label: 'TMS', smiles: '[Si](C)(C)C', formula: f('C3H9Si') },
  { label: 'TES', smiles: '[Si](CC)(CC)CC', formula: f('C6H15Si') },
  { label: 'TBS', smiles: '[Si](C)(C)C(C)(C)C', formula: f('C6H15Si') },
  { label: 'TIPS', smiles: '[Si](C(C)C)(C(C)C)C(C)C', formula: f('C9H21Si') },
  { label: 'OTMS', smiles: 'O[Si](C)(C)C', formula: f('C3H9OSi'), reversed: 'TMSO' },
  { label: 'OTBS', smiles: 'O[Si](C)(C)C(C)(C)C', formula: f('C6H15OSi'), reversed: 'TBSO' },
];

const BY_LABEL = new Map(ABBREVIATIONS.map((a) => [a.label, a]));
const BY_LOWER = new Map(ABBREVIATIONS.map((a) => [a.label.toLowerCase(), a]));
const BY_REVERSED = new Map(ABBREVIATIONS.filter((a) => a.reversed).map((a) => [a.reversed!, a]));
const parsedCache = new Map<string, ParsedLabel | null>();

/** Composite label (PPh2, ZnCl_2^{2+}, CH2CH2OH...) read from elements and group names, or null. */
export function parsedLabel(label: string): ParsedLabel | null {
  if (!parsedCache.has(label)) parsedCache.set(label, parseLabel(label, BY_LABEL));
  return parsedCache.get(label)!;
}

/** A known group, or a composite label that reads as a structure. */
export function abbreviation(label: string): Abbreviation | undefined {
  return BY_LABEL.get(label) ?? parsedLabel(label) ?? undefined;
}

/**
 * Lookup for typed text: a known group, case-insensitive ("ome" -> OMe, "tms" -> TMS) or in
 * its reversed form (MeO -> OMe), else a composite label (case-sensitive: case is meaning).
 */
export function findAbbreviation(text: string): Abbreviation | undefined {
  return BY_LABEL.get(text) ?? BY_REVERSED.get(text) ?? BY_LOWER.get(text.toLowerCase()) ?? parsedLabel(text) ?? undefined;
}

export function isParsed(a: Abbreviation): a is ParsedLabel {
  return (a as ParsedLabel).parsed === true;
}

/** How many bonds to the drawing the group takes: one for a known group, else what the head has left. */
export function maxBonds(a: Abbreviation): number {
  return isParsed(a) ? a.maxBonds : 1;
}

/** Element symbol of the attachment atom (first atom of the group SMILES). */
export function attachmentElement(a: Abbreviation): string {
  if (isParsed(a)) return a.head;
  const m = a.smiles.match(/^\[?([A-Z][a-z]?|[cnos])/)!;
  const s = m[1];
  return s.length === 1 && s === s.toLowerCase() ? s.toUpperCase() : s;
}
