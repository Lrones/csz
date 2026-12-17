import { ELEMENT_ROWS, ISOTOPE_ROWS } from './element-data';
import { STANDARD_ATOMIC_WEIGHTS } from './atomic-weights';

export interface ElementInfo {
  symbol: string;
  number: number;
  /** Standard atomic weight (IUPAC CIAAW, see atomic-weights.ts; RDKit's value where CIAAW gives none). */
  weight: number;
  /** Mass of the most abundant isotope. */
  monoisotopic: number;
}

const BY_SYMBOL = new Map<string, ElementInfo>(
  ELEMENT_ROWS.map(([symbol, number, weight, monoisotopic]) => [symbol, { symbol, number, weight: STANDARD_ATOMIC_WEIGHTS[symbol] ?? weight, monoisotopic }]),
);

const ISOTOPE_MASS = new Map<string, number>(ISOTOPE_ROWS.map(([s, a, m]) => [`${a}${s}`, m]));

export function element(symbol: string): ElementInfo | undefined {
  return BY_SYMBOL.get(symbol);
}

/** Placeholder atoms of templates: M (central atom) and L (ligand). Not real elements. */
export const PLACEHOLDERS = new Set(['M', 'L']);

/**
 * Pseudo-atoms: the template placeholders M and L, and any free text label (R, X, Nu, "polymer
 * chain"...). They carry no hydrogens, no lone pairs and no mass, and block SMILES output.
 */
export function isPlaceholder(symbol: string): boolean {
  return PLACEHOLDERS.has(symbol) || !BY_SYMBOL.has(symbol);
}

/**
 * Mark (a private-use character, never drawn) that keeps a generic group from being read as the
 * element with the same symbol: "Ar" + mark is an aryl group, plain "Ar" is argon.
 */
export const GENERIC_MARK = '\uE000';

/** The symbol as written on the drawing (without the generic mark). */
export function shownSymbol(el: string): string {
  return el.includes(GENERIC_MARK) ? el.split(GENERIC_MARK).join('') : el;
}

export interface GenericGroup {
  /** What goes into Atom.el. */
  el: string;
  /** Meaning, for tooltips. */
  title: string;
}

/**
 * Generic groups and pseudo-atoms of structure diagrams and mechanisms (IUPAC 2008, GR-2.3 and
 * GR-6): substituents R, aryl Ar, halogen X, nucleophile Nu, leaving group LG... They carry no
 * hydrogens and no mass. Symbols that are also elements (Ar, Y) are marked.
 */
export const GENERIC_GROUPS: readonly GenericGroup[] = [
  { el: 'R', title: 'R: any substituent (alkyl, aryl, H...)' },
  { el: 'R′', title: 'R′: a second, different substituent' },
  { el: 'R″', title: 'R″: a third substituent' },
  { el: 'R^1', title: 'R¹: numbered substituent' },
  { el: 'R^2', title: 'R²: numbered substituent' },
  { el: 'R^3', title: 'R³: numbered substituent' },
  { el: 'R^4', title: 'R⁴: numbered substituent' },
  { el: `Ar${GENERIC_MARK}`, title: 'Ar: aryl group (not argon)' },
  { el: 'Ar′', title: 'Ar′: a second aryl group' },
  { el: 'Het', title: 'Het: heteroaryl or heterocyclic group' },
  { el: 'X', title: 'X: halogen, or any heteroatom group' },
  { el: 'Hal', title: 'Hal: halogen' },
  { el: `Y${GENERIC_MARK}`, title: 'Y: generic heteroatom or group (not yttrium)' },
  { el: 'Z', title: 'Z: generic group (often electron-withdrawing)' },
  { el: 'Nu', title: 'Nu: nucleophile' },
  { el: 'E', title: 'E: electrophile' },
  { el: 'LG', title: 'LG: leaving group' },
  { el: 'PG', title: 'PG: protecting group' },
  { el: 'EWG', title: 'EWG: electron-withdrawing group' },
  { el: 'EDG', title: 'EDG: electron-donating group' },
  { el: 'L', title: 'L: ligand (placeholder)' },
  { el: 'M', title: 'M: metal (placeholder)' },
];

/** Typed label → generic group where the text alone would mean an element ("Ar" → aryl). */
export function genericFromTyped(text: string): string | undefined {
  return text === 'Ar' ? `Ar${GENERIC_MARK}` : undefined;
}

export function isElementSymbol(s: string): boolean {
  return BY_SYMBOL.has(s);
}

/** Exact mass of a given isotope; falls back to the mass number when unknown. */
export function isotopeMass(symbol: string, massNumber: number): number {
  return ISOTOPE_MASS.get(`${massNumber}${symbol}`) ?? massNumber;
}

/**
 * Elements that receive implicit hydrogens (the usual "organic subset").
 * Value: allowed neutral valences, smallest first.
 */
const VALENCES: Record<string, number[]> = {
  B: [3], C: [4], N: [3], O: [2], F: [1], Si: [4], P: [3, 5], S: [2, 4, 6], Cl: [1], Se: [2, 4, 6],
  Br: [1], I: [1, 3, 5], As: [3, 5], H: [1],
};

/** Valence electrons for the isoelectronic shift of charged main-group atoms. */
const VALENCE_ELECTRONS: Record<string, number> = {
  H: 1, B: 3, C: 4, Si: 4, N: 5, P: 5, As: 5, O: 6, S: 6, Se: 6, F: 7, Cl: 7, Br: 7, I: 7,
};

const ELECTRONS_TO_VALENCE: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 3, 6: 2, 7: 1 };

/**
 * Allowed valences of an atom with the given charge, or null when the element never
 * gets implicit hydrogens (metals, noble gases...).
 * Charged first-row atoms follow their isoelectronic neutral (N+ like C, O- like F, C- like N...).
 */
export function allowedValences(symbol: string, charge: number): number[] | null {
  const base = VALENCES[symbol];
  if (!base) return null;
  if (charge === 0) return base;
  const e = VALENCE_ELECTRONS[symbol] - charge;
  const v = ELECTRONS_TO_VALENCE[e];
  if (v === undefined) return [0];
  // Heavier atoms keep their expanded valences shifted by the same amount.
  const shift = v - base[0];
  return base.map((x) => x + shift).filter((x) => x >= 0);
}

export function isMetal(symbol: string): boolean {
  const info = element(symbol);
  if (!info) return false;
  const nonMetals = new Set(['H', 'He', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Si', 'P', 'S', 'Cl', 'Ar', 'Ge', 'As', 'Se', 'Br',
    'Kr', 'Sb', 'Te', 'I', 'Xe', 'At', 'Rn', 'Og', 'Ts']);
  return !nonMetals.has(symbol);
}

/** Jmol colours (CC0), used by the "Jmol" element colour scheme. */
const JMOL: Record<string, string> = {
  H: '#FFFFFF', He: '#D9FFFF', Li: '#CC80FF', Be: '#C2FF00', B: '#FFB5B5', C: '#909090', N: '#3050F8', O: '#FF0D0D',
  F: '#90E050', Ne: '#B3E3F5', Na: '#AB5CF2', Mg: '#8AFF00', Al: '#BFA6A6', Si: '#F0C8A0', P: '#FF8000', S: '#FFFF30',
  Cl: '#1FF01F', Ar: '#80D1E3', K: '#8F40D4', Ca: '#3DFF00', Sc: '#E6E6E6', Ti: '#BFC2C7', V: '#A6A6AB', Cr: '#8A99C7',
  Mn: '#9C7AC7', Fe: '#E06633', Co: '#F090A0', Ni: '#50D050', Cu: '#C88033', Zn: '#7D80B0', Ga: '#C28F8F',
  Ge: '#668F8F', As: '#BD80E3', Se: '#FFA100', Br: '#A62929', Kr: '#5CB8D1', Rb: '#702EB0', Sr: '#00FF00',
  Y: '#94FFFF', Zr: '#94E0E0', Nb: '#73C2C9', Mo: '#54B5B5', Tc: '#3B9E9E', Ru: '#248F8F', Rh: '#0A7D8C',
  Pd: '#006985', Ag: '#C0C0C0', Cd: '#FFD98F', In: '#A67573', Sn: '#668080', Sb: '#9E63B5', Te: '#D47A00',
  I: '#940094', Xe: '#429EB0', Cs: '#57178F', Ba: '#00C900', La: '#70D4FF', Hf: '#4DC2FF', Ta: '#4DA6FF',
  W: '#2194D6', Re: '#267DAB', Os: '#266696', Ir: '#175487', Pt: '#D0D0E0', Au: '#FFD123', Hg: '#B8B8D0',
  Tl: '#A6544D', Pb: '#575961', Bi: '#9E4FB5', U: '#008FFF',
};

/** The plain Jmol colour of an element (3D view), grey for elements without one. */
export function jmolColor(symbol: string): string {
  return JMOL[symbol] ?? '#C080C0';
}

/**
 * Colour for an element label/bond half on a white page. Pale Jmol colours are darkened
 * until they reach a readable contrast (WCAG ratio >= 3 against white).
 */
/** User-chosen element colours (#rrggbb) that override the scheme; set from the periodic table. */
const customColors = new Map<string, string>();

export function setCustomElementColors(colors: Record<string, string>): void {
  customColors.clear();
  for (const [el, hex] of Object.entries(colors)) if (/^#[0-9a-f]{6}$/i.test(hex)) customColors.set(el, hex.toLowerCase());
}

export function customElementColors(): Record<string, string> {
  return Object.fromEntries(customColors);
}

/** Default colour of an element in the element-colour scheme (no custom colour applied). */
export function defaultElementColor(symbol: string): string {
  return schemeColor(symbol);
}

export function elementColor(symbol: string, scheme: 'mono' | 'jmol'): string {
  if (scheme === 'mono') return '#000000';
  return customColors.get(symbol) ?? schemeColor(symbol);
}

function schemeColor(symbol: string): string {
  if (symbol === 'C' || symbol === 'H') return '#000000';
  const hex = JMOL[symbol];
  if (!hex) return '#000000';
  let [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (let i = 0; i < 20 && contrastOnWhite(r, g, b) < 3; i++) {
    r *= 0.9; g *= 0.9; b *= 0.9;
  }
  return '#' + [r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');
}

function contrastOnWhite(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return 1.05 / (l + 0.05);
}

/**
 * Starting colour for a label highlight: the complementary hue of the element colour, made
 * light enough to sit behind text. Black, grey and white elements (C, H...) get a light yellow.
 */
export function defaultHighlight(symbol: string): string {
  const hex = elementColor(BY_SYMBOL.has(symbol) ? symbol : 'C', 'jmol').replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.15 || d < 0.08) return '#fff176';
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360 + 180) % 360;
  return hslHex(h, 0.85, 0.8);
}

function hslHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}
