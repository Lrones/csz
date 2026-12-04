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
  /** Charges as + / − or circled ⊕ / ⊖. */
  chargeStyle: 'plain' | 'circled';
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
}

export const DEFAULTS = {
  subScale: 0.7,
  chargeStyle: 'plain',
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
  return { id, name, bondLength, lineWidth, boldWidth, bondSpacing, fontFamily, fontSize, margin: 1.6 * k, hashSpacing: 2.5 * k, ...DEFAULTS };
}

export const STYLES: DrawingStyle[] = [
  scaled('acs', 'ACS 1996 (JACS, Org. Lett.)', 14.4, 0.6, 2.0, 0.18, 'Arial, Helvetica, sans-serif', 10),
  scaled('angew', 'Angewandte Chemie', 17, 0.75, 2.6, 0.18, 'Arial, Helvetica, sans-serif', 12),
  scaled('nature', 'Nature', 10.8, 0.6, 1.56, 0.18, 'Helvetica, Arial, sans-serif', 6),
  scaled('rsc', 'RSC', 12.15, 0.4, 1.55, 0.2, 'Arial, Helvetica, sans-serif', 7),
  scaled('beilstein', 'Beilstein', 11.5, 0.5, 1.6, 0.18, 'Arial, Helvetica, sans-serif', 8),
];

/** Fonts offered in the style dialog (with fallbacks); any other CSS font list can be typed. */
export const FONTS: [string, string][] = [
  ['Arial', 'Arial, Helvetica, sans-serif'],
  ['Helvetica', 'Helvetica, Arial, sans-serif'],
  ['Times New Roman', "'Times New Roman', Times, serif"],
  ['Calibri', 'Calibri, Carlito, sans-serif'],
  ['Segoe UI', "'Segoe UI', system-ui, sans-serif"],
  ['Verdana', 'Verdana, Geneva, sans-serif'],
  ['Georgia', 'Georgia, serif'],
];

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
    fontFamily: typeof s.fontFamily === 'string' && s.fontFamily.trim() && !/[<>"{};]/.test(s.fontFamily) ? s.fontFamily.trim().slice(0, 120) : base.fontFamily,
    fontSize: num(s.fontSize, 2, 72, base.fontSize),
    subScale: num(s.subScale, 0.4, 1, base.subScale ?? DEFAULTS.subScale),
    chargeStyle: oneOf(s.chargeStyle, ['plain', 'circled'] as const, base.chargeStyle ?? DEFAULTS.chargeStyle),
    carbons: oneOf(s.carbons, ['none', 'terminal', 'all'] as const, base.carbons ?? DEFAULTS.carbons),
    hetH: typeof s.hetH === 'boolean' ? s.hetH : (base.hetH ?? DEFAULTS.hetH),
    lineCap: oneOf(s.lineCap, ['round', 'butt'] as const, base.lineCap ?? DEFAULTS.lineCap),
    chainAngle: num(s.chainAngle, 90, 180, base.chainAngle ?? DEFAULTS.chainAngle),
    snapAngle: num(s.snapAngle, 1, 90, base.snapAngle ?? DEFAULTS.snapAngle),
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
