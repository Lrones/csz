import { BUILTIN_FONTS, builtinFont } from './fonts';
/**
 * Drawing styles ("style sheets"): journal presets and the user's own, saved in the browser.
 * Lengths in pt. Preset values read from the publishers' ChemDraw style sheets (CDX document
 * settings: chain angle, bond spacing, bond length, bold width, line width, label margin, hash
 * spacing, label font).
 */
export interface DrawingStyle {
  id: string;
  name: string;
  bondLength: number;
  lineWidth: number;
  /** Width of bold bonds and of the wide end of wedges. */
  boldWidth: number;
  /** Double bond spacing as a fraction of the bond length. */
  bondSpacing: number;
  /** Free space between a bond end and an atom label. */
  margin: number;
  /** Distance between the lines of a hashed wedge. */
  hashSpacing: number;
  fontFamily: string;
  fontSize: number;
  /** Size of sub- and superscripts as a fraction of the font size. */
  subScale: number;
  /** Carbon labels: none (skeletal), terminal CH3 groups, or every carbon. */
  carbons: 'none' | 'terminal' | 'all';
  /** Implicit hydrogens on heteroatoms (OH, NH2) are written. */
  hetH: boolean;
  /** Line ends of bonds. */
  lineCap: 'round' | 'butt';
  /** Bond angle of new chains (degrees). */
  chainAngle: number;
  /** Angle grid for drawn bonds (degrees). */
  snapAngle: number;
  /** Width of the highlight band along a bond. */
  bondHighlight: number;
  /** Free space between an atom label and the edge of its highlight. */
  atomHighlight: number;
}

export const DEFAULTS = {
  subScale: 0.7,
  carbons: 'none',
  hetH: true,
  lineCap: 'round',
  chainAngle: 120,
  snapAngle: 15,
} as const satisfies Partial<DrawingStyle>;

function scaled(
  id: string,
  name: string,
  bondLength: number,
  lineWidth: number,
  boldWidth: number,
  bondSpacing: number,
  fontFamily: string,
  fontSize: number,
): DrawingStyle {
  // Margin and hash spacing are not in every sheet; scale the ACS 1996 values (1.6 / 2.5 pt at 14.4 pt).
  const k = bondLength / 14.4;
  // Highlights: a bond band as wide as the editor's selection mark of a bond + 10 %; the label
  // highlight 0.18 font sizes larger than the label.
  return {
    id, name, bondLength, lineWidth, boldWidth, bondSpacing, fontFamily, fontSize, margin: 1.6 * k, hashSpacing: 2.5 * k,
    bondHighlight: bondLength * 0.286, atomHighlight: fontSize * 0.18, ...DEFAULTS,
  };
}

export const STYLES: DrawingStyle[] = [
  scaled('acs', 'ACS 1996 (JACS, Org. Lett.)', 14.4, 0.6, 2.0, 0.18, 'Arimo', 10),
  scaled('angew', 'Angewandte Chemie', 17, 0.75, 2.6, 0.18, 'Arimo', 12),
  scaled('nature', 'Nature', 10.8, 0.6, 1.56, 0.18, 'Arimo', 6),
  scaled('rsc', 'RSC', 12.15, 0.4, 1.55, 0.2, 'Arimo', 7),
  scaled('beilstein', 'Beilstein', 11.5, 0.5, 1.6, 0.18, 'Arimo', 8),
];

/** Fonts offered in the style dialog: only the fonts built into CSZ (see fonts.ts). */
export const FONTS: [string, string][] = BUILTIN_FONTS.map((f) => [f.label, f.css]);

const num = (v: unknown, lo: number, hi: number, dflt: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);
const oneOf = <T extends string>(v: unknown, opts: readonly T[], dflt: T): T => (opts.includes(v as T) ? (v as T) : dflt);

/** A complete, valid style from stored or loaded data; missing values come from `base`. */
export function normalizeStyle(v: unknown, base: DrawingStyle = STYLES[0]): DrawingStyle {
  const s = (v && typeof v === 'object' ? v : {}) as Partial<DrawingStyle>;
  return {
    id: typeof s.id === 'string' && s.id ? s.id.slice(0, 80) : 'custom',
    name: typeof s.name === 'string' && s.name.trim() ? s.name.trim().slice(0, 80) : 'Custom',
    bondLength: num(s.bondLength, 3, 100, base.bondLength),
    lineWidth: num(s.lineWidth, 0.05, 10, base.lineWidth),
    boldWidth: num(s.boldWidth, 0.1, 20, base.boldWidth),
    bondSpacing: num(s.bondSpacing, 0.05, 0.5, base.bondSpacing),
    margin: num(s.margin, 0, 20, base.margin),
    hashSpacing: num(s.hashSpacing, 0.3, 20, base.hashSpacing),
    // Only built-in fonts: other names (also from older files) map to the closest one.
    fontFamily: builtinFont(typeof s.fontFamily === 'string' && s.fontFamily.trim() ? s.fontFamily : base.fontFamily).css,
    fontSize: num(s.fontSize, 2, 72, base.fontSize),
    subScale: num(s.subScale, 0.4, 1, base.subScale ?? DEFAULTS.subScale),
    carbons: oneOf(s.carbons, ['none', 'terminal', 'all'] as const, base.carbons ?? DEFAULTS.carbons),
    hetH: typeof s.hetH === 'boolean' ? s.hetH : (base.hetH ?? DEFAULTS.hetH),
    lineCap: oneOf(s.lineCap, ['round', 'butt'] as const, base.lineCap ?? DEFAULTS.lineCap),
    chainAngle: num(s.chainAngle, 90, 180, base.chainAngle ?? DEFAULTS.chainAngle),
    snapAngle: num(s.snapAngle, 1, 90, base.snapAngle ?? DEFAULTS.snapAngle),
    // Older styles without these values: derived from their own bond length and font size.
    bondHighlight: num(s.bondHighlight, 0.5, 50, typeof s.bondLength === 'number' ? s.bondLength * 0.286 : base.bondHighlight),
    atomHighlight: num(s.atomHighlight, 0, 20, typeof s.fontSize === 'number' ? s.fontSize * 0.18 : base.atomHighlight),
  };
}

/** The user's own styles (saved in this browser only). */
let userStyles: DrawingStyle[] = [];
const STORE = 'csz.styles';

export function loadUserStyles(): DrawingStyle[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    userStyles = Array.isArray(raw) ? raw.map((s) => normalizeStyle(s)).filter((s) => s.id.startsWith('user:')) : [];
  } catch {
    userStyles = [];
  }
  return userStyles;
}

export function userStylesList(): DrawingStyle[] {
  return userStyles;
}

/** Saves (or replaces, by name) one of the user's own styles; returns it. */
export function saveUserStyle(style: DrawingStyle, name: string): DrawingStyle {
  const s = normalizeStyle({ ...style, name, id: `user:${name.trim().toLowerCase()}` });
  userStyles = [...userStyles.filter((x) => x.id !== s.id), s];
  try {
    localStorage.setItem(STORE, JSON.stringify(userStyles));
  } catch {
    // Storage unavailable (private mode): the style stays for this session.
  }
  return s;
}

export function deleteUserStyle(id: string): void {
  userStyles = userStyles.filter((x) => x.id !== id);
  try {
    localStorage.setItem(STORE, JSON.stringify(userStyles));
  } catch {
    // ignore
  }
}

export function styleById(id: string): DrawingStyle {
  return STYLES.find((s) => s.id === id) ?? userStyles.find((s) => s.id === id) ?? STYLES[0];
}

/** Units for lengths in the style dialog. */
export type LengthUnit = 'pt' | 'mm' | 'px';
const PER_PT: Record<LengthUnit, number> = { pt: 1, mm: 25.4 / 72, px: 96 / 72 };
export const toUnit = (pt: number, u: LengthUnit) => pt * PER_PT[u];
export const fromUnit = (v: number, u: LengthUnit) => v / PER_PT[u];
