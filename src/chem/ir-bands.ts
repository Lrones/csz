import type { Molecule } from '../model/molecule';
import { substructureMatches } from './rdkit';

/**
 * Typical IR bands of functional groups (textbook ranges, wavenumbers in cm⁻¹), found in the
 * structure by SMARTS. Shown in the Analysis window as a guide for assigning a measured
 * spectrum without a calculation. A more specific group hides a more general one on the same
 * atoms (ester C=O hides ketone C=O).
 */
export interface Band {
  id: string;
  name: string;
  /** cm⁻¹, e.g. "1735–1750". */
  range: string;
  strength: 's' | 'm' | 'w' | 'var';
  note?: string;
  smarts: string;
  /** Ids of more general bands this one replaces on the same atoms. */
  hides?: string[];
}

export const BANDS: Band[] = [
  { id: 'oh-acid', name: 'O–H, carboxylic acid', range: '2500–3300', strength: 's', note: 'very broad', smarts: '[CX3](=O)[OX2H1]', hides: ['oh'] },
  { id: 'oh', name: 'O–H, alcohol / phenol', range: '3200–3550', strength: 's', note: 'broad (H-bonded); free 3600–3650', smarts: '[OX2H1][#6,#1]' },
  { id: 'nh-amide', name: 'N–H, amide', range: '3150–3450', strength: 'm', smarts: '[NX3;H1,H2][CX3]=O', hides: ['nh'] },
  { id: 'nh', name: 'N–H, amine', range: '3300–3500', strength: 'm', note: 'NH2: two bands', smarts: '[NX3;H1,H2;!$(N[#6]=[O,S])]' },
  { id: 'ch-alkyne', name: '≡C–H', range: '3260–3330', strength: 's', note: 'sharp', smarts: '[CH1]#[#6]' },
  { id: 'ch-sp2', name: '=C–H and aromatic C–H', range: '3000–3100', strength: 'm', smarts: '[$([CX3H1,CX3H2]=[#6]),$([cH1])]' },
  { id: 'ch-sp3', name: 'C–H, sp³', range: '2850–2960', strength: 's', smarts: '[CX4;!H0]' },
  { id: 'ch-ald', name: 'C–H, aldehyde', range: '2700–2850', strength: 'w', note: 'two bands (Fermi doublet)', smarts: '[CX3H1](=O)[#6,#1]' },
  { id: 'nco', name: 'N=C=O, isocyanate', range: '2250–2275', strength: 's', smarts: 'N=C=O' },
  { id: 'cn', name: 'C≡N, nitrile', range: '2210–2260', strength: 'm', smarts: '[CX2]#[NX1]' },
  { id: 'n3', name: 'N₃, azide', range: '2100–2160', strength: 's', smarts: '[$(N=[N+]=[N-]),$([N-][N+]#N)]' },
  { id: 'cc-triple', name: 'C≡C', range: '2100–2260', strength: 'w', note: 'weak or absent when symmetric', smarts: '[#6]#[#6]' },
  { id: 'mco', name: 'C≡O, terminal metal carbonyl', range: '1850–2120', strength: 's', smarts: '[$([C-]#[O+]),$([CX1]#[OX1])]' },
  { id: 'co-anh', name: 'C=O, anhydride', range: '1800–1830 and 1740–1775', strength: 's', note: 'two bands', smarts: '[CX3](=O)[OX2][CX3]=O', hides: ['co-ester', 'co-ketone', 'co-conj'] },
  { id: 'co-acyl-hal', name: 'C=O, acid halide', range: '1785–1815', strength: 's', smarts: '[CX3](=O)[F,Cl,Br,I]', hides: ['co-ketone', 'co-conj'] },
  { id: 'co-ester', name: 'C=O, ester', range: '1735–1750', strength: 's', note: 'conjugated 1715–1730; lactones of small rings higher', smarts: '[#6][CX3](=O)[OX2][#6]', hides: ['co-ketone', 'co-conj'] },
  { id: 'co-ald', name: 'C=O, aldehyde', range: '1720–1740', strength: 's', note: 'conjugated 1685–1710', smarts: '[CX3H1](=O)[#6,#1]', hides: ['co-ketone', 'co-conj'] },
  { id: 'co-acid', name: 'C=O, carboxylic acid', range: '1700–1725', strength: 's', smarts: '[CX3](=O)[OX2H1]', hides: ['co-ketone', 'co-conj'] },
  { id: 'co-conj', name: 'C=O, conjugated ketone', range: '1665–1690', strength: 's', smarts: '[$([#6]=[#6]),$(c)][CX3](=O)[#6]', hides: ['co-ketone'] },
  { id: 'co-ketone', name: 'C=O, ketone', range: '1705–1725', strength: 's', note: 'cyclopentanone ~1745', smarts: '[#6][CX3](=O)[#6]' },
  { id: 'co-amide', name: 'C=O, amide (amide I)', range: '1630–1690', strength: 's', note: 'amide II (N–H bend) 1510–1570', smarts: '[CX3](=O)[NX3]', hides: ['co-ketone', 'co-conj'] },
  { id: 'cn-double', name: 'C=N, imine / oxime', range: '1640–1690', strength: 'var', smarts: '[CX3]=[NX2]' },
  { id: 'cc-double', name: 'C=C, alkene', range: '1620–1680', strength: 'var', note: 'weak when symmetric', smarts: '[CX3]=[CX3]' },
  { id: 'arom', name: 'C=C, aromatic ring', range: '1450–1600', strength: 'm', note: 'two to four bands', smarts: 'c1ccccc1' },
  { id: 'no2', name: 'NO₂', range: '1500–1560 and 1300–1370', strength: 's', smarts: '[$([N+](=O)[O-]),$(N(=O)=O)]' },
  { id: 'so2', name: 'SO₂ (sulfone, sulfonamide, sulfonate)', range: '1300–1350 and 1120–1160', strength: 's', smarts: '[SX4](=O)(=O)', hides: ['so'] },
  { id: 'so', name: 'S=O, sulfoxide', range: '1030–1070', strength: 's', smarts: '[SX3]=O' },
  { id: 'po', name: 'P=O', range: '1250–1300', strength: 's', smarts: '[PX4]=O' },
  { id: 'co-single', name: 'C–O (alcohol, ether, ester)', range: '1000–1300', strength: 's', smarts: '[CX4,c][OX2]' },
  { id: 'cf', name: 'C–F', range: '1000–1400', strength: 's', smarts: '[#6]F' },
  { id: 'ccl', name: 'C–Cl', range: '600–800', strength: 's', smarts: '[#6]Cl' },
  { id: 'cbr', name: 'C–Br', range: '500–600', strength: 's', smarts: '[#6]Br' },
];

export interface BandHit {
  band: Band;
  /** Matches: atom ids in the drawing (atoms of expanded group labels are left out). */
  matches: number[][];
}

/** Bands of the functional groups in the structure, in table order; null if RDKit cannot take it. */
export async function irBands(mol: Molecule): Promise<BandHit[] | null> {
  const found = await substructureMatches(mol, BANDS.map((b) => b.smarts));
  if (!found) return null;
  const hits: BandHit[] = [];
  BANDS.forEach((band, i) => {
    if (found[i].length) hits.push({ band, matches: found[i] });
  });
  // More specific groups hide general ones that share at least two atoms with them.
  const hidden = new Set<string>();
  for (const h of hits) {
    for (const id of h.band.hides ?? []) {
      const other = hits.find((x) => x.band.id === id);
      if (!other) continue;
      other.matches = other.matches.filter((m) => !h.matches.some((hm) => m.filter((a) => hm.includes(a)).length >= 2));
      if (!other.matches.length) hidden.add(id);
    }
  }
  return hits.filter((h) => !hidden.has(h.band.id));
}
