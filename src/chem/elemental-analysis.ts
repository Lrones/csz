import { element, isotopeMass } from '../model/elements';

/**
 * Elemental analysis: the calculated mass fraction of every element in a formula, compared with
 * measured values (combustion analysis for C, H, N, S; ICP-OES or similar for metals and other
 * elements, down to the ppm range).
 *
 * The mass fraction of an element is (number of its atoms × its standard atomic weight) / M.
 * Atoms labelled with an isotope (D, ¹³C...) count with the mass of that isotope and are reported
 * under their element, as a combustion analyser sees them (D burns to water like H).
 */

/** One element of the analysis. */
export interface AnalysisRow {
  symbol: string;
  /** Number of atoms (labelled isotopes included). */
  count: number;
  /** Calculated mass fraction, 0…1. */
  fraction: number;
}

/** Rows in the order of the formula (Hill order), and the molar mass they refer to. */
export function elementalAnalysis(parts: readonly (readonly [string, number])[]): { rows: AnalysisRow[]; mw: number } {
  const mass = new Map<string, number>();
  const count = new Map<string, number>();
  let mw = 0;
  for (const [key, n] of parts) {
    const iso = /^\^(\d+)(.+)$/.exec(key);
    const symbol = iso ? iso[2] : key;
    const info = element(symbol);
    if (!info) continue;
    const m = n * (iso ? isotopeMass(symbol, Number(iso[1])) : info.weight);
    mass.set(symbol, (mass.get(symbol) ?? 0) + m);
    count.set(symbol, (count.get(symbol) ?? 0) + n);
    mw += m;
  }
  const rows = [...mass.entries()].map(([symbol, m]) => ({ symbol, count: count.get(symbol)!, fraction: mw ? m / mw : 0 }));
  return { rows, mw };
}

export type Unit = '%' | 'ppm';

/**
 * Tolerance for one element. 'abs': the allowed difference in the display unit's own terms,
 * stored as a mass fraction (0.004 = 0.40 percentage points); 'rel': percent of the calculated
 * value (2 = ±2 %).
 */
export interface Tolerance {
  mode: 'abs' | 'rel';
  value: number;
}

/** Journal practice for combustion analysis: found within ±0.4 percentage points of calculated (ACS). */
export const COMBUSTION = new Set(['C', 'H', 'N', 'S']);

export function defaultTolerance(symbol: string): Tolerance {
  return COMBUSTION.has(symbol) ? { mode: 'abs', value: 0.004 } : { mode: 'rel', value: 2 };
}

/** The allowed difference as a mass fraction. */
export function allowedDifference(calc: number, tol: Tolerance): number {
  return tol.mode === 'abs' ? tol.value : (calc * tol.value) / 100;
}

/** Found within the tolerance? (null when nothing was measured). */
export function withinTolerance(calc: number, found: number | null, tol: Tolerance): boolean | null {
  if (found === null || !Number.isFinite(found)) return null;
  // A little slack for the rounding of the displayed values.
  return Math.abs(found - calc) <= allowedDifference(calc, tol) + 1e-9;
}

/** Mass fraction → number in the unit. */
export function toUnit(fraction: number, unit: Unit): number {
  return unit === '%' ? fraction * 100 : fraction * 1e6;
}

/** Number in the unit → mass fraction. */
export function fromUnit(value: number, unit: Unit): number {
  return unit === '%' ? value / 100 : value / 1e6;
}

/**
 * The value as reported: percent with two decimals (journal practice for combustion analysis);
 * ppm with three significant digits, at least as an integer.
 */
export function formatValue(fraction: number, unit: Unit): string {
  const v = toUnit(fraction, unit);
  if (unit === '%') return v.toFixed(2);
  if (v >= 100) return Math.round(v).toString();
  return v.toPrecision(3);
}

/** Hill formula as plain text (isotopes written ¹³C style would not paste well: ^13C → (13C)). */
function plainFormula(parts: readonly (readonly [string, number])[]): string {
  return parts.map(([k, n]) => k.replace(/^\^(\d+)(.+)$/, '($1$2)') + (n > 1 ? n : '')).join('');
}

/**
 * The analysis as a sentence in journal style (ACS, Angewandte, RSC use the same form):
 * "Anal. Calcd for C9H8O4: C, 60.00; H, 4.48. Found: C, 59.87; H, 4.51."
 * `reported` lists the elements to state (in row order); `found` the measured fractions.
 */
export function analysisSentence(
  parts: readonly (readonly [string, number])[],
  rows: readonly AnalysisRow[],
  reported: ReadonlySet<string>,
  found: ReadonlyMap<string, number>,
  units: ReadonlyMap<string, Unit>,
  charge = 0,
): string {
  const shown = rows.filter((r) => reported.has(r.symbol));
  if (!shown.length) return '';
  const unitOf = (s: string) => units.get(s) ?? '%';
  const item = (s: string, f: number) => `${s}, ${formatValue(f, unitOf(s))}${unitOf(s) === 'ppm' ? ' ppm' : ''}`;
  const q = charge ? `${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '−'}` : '';
  let text = `Anal. Calcd for ${plainFormula(parts)}${q}: ${shown.map((r) => item(r.symbol, r.fraction)).join('; ')}.`;
  const measured = shown.filter((r) => found.has(r.symbol));
  if (measured.length) text += ` Found: ${measured.map((r) => item(r.symbol, found.get(r.symbol)!)).join('; ')}.`;
  return text;
}
