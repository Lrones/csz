import { element, isotopeMass } from '../model/elements';
import { NATURAL_ISOTOPES } from '../model/isotope-data';

/**
 * High-resolution mass spectrum simulation, fully local: isotopic fine structure of an ion from
 * its molecular formula, and the profile and centroids a mass spectrometer of a given
 * resolving power would show.
 */

export const ELECTRON_MASS = 0.000548579909;

interface Isotope {
  a: number;
  mass: number;
  p: number;
}

const ISOTOPES = new Map<string, Isotope[]>(
  NATURAL_ISOTOPES.map(([s, list]) => [s, list.map(([a, mass, p]) => ({ a, mass, p })).sort((x, y) => y.p - x.p)]),
);

/** Natural isotopes of an element, most abundant first; one pseudo-isotope for elements without a natural composition. */
export function naturalIsotopes(symbol: string): Isotope[] | null {
  const iso = ISOTOPES.get(symbol);
  if (iso) return iso;
  const info = element(symbol);
  return info ? [{ a: Math.round(info.monoisotopic), mass: info.monoisotopic, p: 1 }] : null;
}

/** Exact mass of a single isotope (labelled atoms such as ¹³C). */
function labelMass(symbol: string, a: number): number {
  return ISOTOPES.get(symbol)?.find((i) => i.a === a)?.mass ?? isotopeMass(symbol, a);
}

/** Element counts; keys are symbols, or "^13C" for labelled isotopes (as in FormulaResult.parts). */
export type Composition = Map<string, number>;

export function compositionOf(parts: Iterable<readonly [string, number]>): Composition {
  const c: Composition = new Map();
  for (const [k, n] of parts) c.set(k, (c.get(k) ?? 0) + n);
  return c;
}

// ---------------------------------------------------------------- adducts

export interface Adduct {
  id: string;
  /** Label without the charge, e.g. "[M+H]". The charge is added from the result. */
  label: string;
  /** Molecules per ion (2 for [2M+H]+). */
  k: number;
  add: [string, number][];
  remove: [string, number][];
  /** Charge added to k times the drawn charge. */
  dz: number;
  /** Shown in the list when the drawn species is neutral / charged. */
  forNeutral: boolean;
  /** Only for fragments (a selection that cuts bonds): the fragment itself as an ion. */
  fragmentOnly?: boolean;
}

const A = (id: string, label: string, dz: number, add: [string, number][] = [], remove: [string, number][] = [], k = 1): Adduct => ({
  id, label, k, add, remove, dz, forNeutral: true,
});

export const ADDUCTS: Adduct[] = [
  { ...A('M', '[M]', 0), forNeutral: false },
  { ...A('F+', '[M]', 1), fragmentOnly: true },
  { ...A('F-', '[M]', -1), fragmentOnly: true },
  A('M+H', '[M+H]', 1, [['H', 1]]),
  A('M+Na', '[M+Na]', 1, [['Na', 1]]),
  A('M+K', '[M+K]', 1, [['K', 1]]),
  A('M+NH4', '[M+NH4]', 1, [['N', 1], ['H', 4]]),
  A('M+Li', '[M+Li]', 1, [['Li', 1]]),
  A('M+Ag', '[M+Ag]', 1, [['Ag', 1]]),
  A('M+H-H2O', '[M+H−H2O]', 1, [], [['H', 1], ['O', 1]]),
  A('M.+', '[M]•', 1),
  A('M+2H', '[M+2H]', 2, [['H', 2]]),
  A('M+H+Na', '[M+H+Na]', 2, [['H', 1], ['Na', 1]]),
  A('2M+H', '[2M+H]', 1, [['H', 1]], [], 2),
  A('2M+Na', '[2M+Na]', 1, [['Na', 1]], [], 2),
  A('M-H', '[M−H]', -1, [], [['H', 1]]),
  A('M+Cl', '[M+Cl]', -1, [['Cl', 1]]),
  A('M+HCOO', '[M+HCOO]', -1, [['C', 1], ['H', 1], ['O', 2]]),
  A('M+CH3COO', '[M+CH3COO]', -1, [['C', 2], ['H', 3], ['O', 2]]),
  A('M-2H', '[M−2H]', -2, [], [['H', 2]]),
  A('M.-', '[M]•', -1),
  A('2M-H', '[2M−H]', -1, [], [['H', 1]], 2),
];

/**
 * Adducts that make sense for a species of the drawn charge. A fragment (selection that cuts
 * bonds) can also be the ion itself, [M]+ or [M]−, offered first.
 */
export function adductsFor(charge: number, fragment = false): Adduct[] {
  return ADDUCTS.filter((a) => {
    if (a.fragmentOnly) return fragment && !charge;
    return (charge ? a.id !== 'M.+' && a.id !== 'M.-' : a.forNeutral) && a.k * charge + a.dz !== 0;
  });
}

/** Ion types that carry one charge and can be taken n times for an n-fold charged ion ([M+H]+ → [M+2H]2+). */
const SCALABLE = new Set(['F+', 'F-', 'M+H', 'M+Na', 'M+K', 'M+NH4', 'M+Li', 'M+Ag', 'M.+', 'M-H', 'M+Cl', 'M+HCOO', 'M+CH3COO', 'M.-']);

/** Whether the charge number of an ion type can be chosen (see withCharge). */
export const chargeScalable = (a: Adduct): boolean => SCALABLE.has(a.id);

/** Multiply charged ion types the charge field replaces ([M+2H]2+ = [M+H]+ taken twice). */
export const REPLACED_BY_CHARGE = new Set(['M+2H', 'M-2H']);

/**
 * The n-fold version of a singly charged ion type: [M+H]+ → [M+2H]2+, [M−H]− → [M−2H]2−,
 * [M]+ → [M]2+ (n electrons removed; a multiply charged ion is not written as a radical).
 * Other ion types and n = 1 are returned unchanged.
 */
export function withCharge(a: Adduct, n: number): Adduct {
  n = Math.round(n);
  if (n <= 1 || !chargeScalable(a)) return a;
  const times = (list: [string, number][]) => list.map(([el, k]) => [el, k * n] as [string, number]);
  const label = a.label.replace(/•$/, '').replace(/([+−])([^\]]+)\]$/, `$1${n}$2]`);
  return { ...a, id: `${a.id}*${n}`, label, add: times(a.add), remove: times(a.remove), dz: a.dz * n };
}

export interface Ion {
  composition: Composition;
  /** Signed charge number of the ion. */
  z: number;
  /** e.g. "[M+H]+", "[M+2H]2+", "[M]•−". */
  label: string;
}

/** The ion formed by an adduct, or an error text when atoms to remove are missing. */
export function makeIon(m: Composition, charge: number, adduct: Adduct): Ion | string {
  const c: Composition = new Map();
  for (const [key, n] of m) c.set(key, n * adduct.k);
  for (const [el, n] of adduct.add) c.set(el, (c.get(el) ?? 0) + n);
  for (const [el, n] of adduct.remove) {
    const have = c.get(el) ?? 0;
    if (have < n) return `${adduct.label} needs ${n} ${el} in the structure`;
    if (have === n) c.delete(el);
    else c.set(el, have - n);
  }
  const z = adduct.k * charge + adduct.dz;
  if (!z) return 'The ion has no charge';
  return { composition: c, z, label: adductLabel(adduct, charge) };
}

/** Ion label with its charge for a species of the drawn charge: "[M+H]+", "[M+2H]2+", "[M]+•". */
export function adductLabel(adduct: Adduct, charge: number): string {
  const z = adduct.k * charge + adduct.dz;
  const q = z ? `${Math.abs(z) > 1 ? Math.abs(z) : ''}${z > 0 ? '+' : '−'}` : '';
  // A radical ion is written [M]+• (charge, then the radical dot).
  return adduct.label.endsWith('•') ? `${adduct.label.slice(0, -1)}${q}•` : `${adduct.label}${q}`;
}

/** Hill formula of a composition with charge, plain text: C9H9O4+, isotopes as ^13C. */
export function ionFormula(c: Composition, z: number): string {
  const bare = (k: string) => k.replace(/^\^\d+/, '');
  const hasC = [...c.keys()].some((k) => bare(k) === 'C');
  const rank = (k: string) => (hasC && bare(k) === 'C' ? 0 : hasC && bare(k) === 'H' ? 1 : 2);
  const keys = [...c.keys()].filter((k) => c.get(k)! > 0).sort((p, q) => rank(p) - rank(q) || (bare(p) < bare(q) ? -1 : bare(p) > bare(q) ? 1 : p.length - q.length));
  const body = keys.map((k) => k + (c.get(k)! > 1 ? c.get(k) : '')).join('');
  return body + (z ? `${Math.abs(z) > 1 ? Math.abs(z) : ''}${z > 0 ? '+' : '−'}` : '');
}

// ---------------------------------------------------------------- fine structure

export interface Stick {
  /** m/z of this isotopologue (electron mass accounted for). */
  mz: number;
  /** Probability (fraction of all ions). */
  p: number;
  /** Heavy or light isotopes relative to the most abundant isotope of each element, e.g. "13C2 37Cl". Empty = monoisotopic. */
  label: string;
  /** Which species of a combined spectrum the stick belongs to (0 = the parent ion). */
  species?: number;
}

interface Partial {
  mass: number;
  p: number;
  counts: number[];
}

/** Isotope distribution of n atoms of one element: all isotope combinations above a pruning limit. */
function elementDistribution(iso: Isotope[], n: number, prune: number): Partial[] {
  let cur: Partial[] = [{ mass: 0, p: 1, counts: iso.map(() => 0) }];
  for (let step = 0; step < n; step++) {
    const next = new Map<string, Partial>();
    let max = 0;
    for (const peak of cur) {
      for (let i = 0; i < iso.length; i++) {
        const counts = peak.counts.slice();
        counts[i]++;
        const key = counts.join(',');
        const p = peak.p * iso[i].p;
        const hit = next.get(key);
        if (hit) hit.p += p;
        else next.set(key, { mass: peak.mass + iso[i].mass, p, counts });
      }
    }
    for (const x of next.values()) max = Math.max(max, x.p);
    cur = [...next.values()].filter((x) => x.p >= max * prune);
  }
  return cur;
}

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const SUB = '₀₁₂₃₄₅₆₇₈₉';
const sup = (n: number) => String(n).replace(/\d/g, (d) => SUP[+d]);
const sub = (n: number) => String(n).replace(/\d/g, (d) => SUB[+d]);

/** "13C2" → "¹³C₂" for display. */
export function prettyIsotopeLabel(label: string): string {
  return label
    .split(' ')
    .filter(Boolean)
    .map((t) => {
      const m = /^(\d+)([A-Z][a-z]?)(\d*)$/.exec(t);
      return m ? sup(+m[1]) + m[2] + (m[3] ? sub(+m[3]) : '') : t;
    })
    .join(' ');
}

export interface PatternOptions {
  /** Isotopologues below this fraction of the most abundant one are dropped (default 1e-6). */
  minRelative?: number;
  /** At most this many isotopologues are kept (default 20000). */
  maxPeaks?: number;
}

/**
 * Isotopic fine structure of an ion: every isotopologue (exact m/z and probability) down to
 * `minRelative` of the most abundant one. Labelled atoms (^13C) are a single isotope.
 */
export function isotopePattern(ion: Ion, opts: PatternOptions = {}): Stick[] {
  const minRel = opts.minRelative ?? 1e-6;
  const maxPeaks = opts.maxPeaks ?? 20000;
  let fixed = 0;
  // Combined distribution, built element by element.
  let acc: { mass: number; p: number; label: string }[] = [{ mass: 0, p: 1, label: '' }];
  const keys = [...ion.composition.keys()].sort();
  for (const key of keys) {
    const n = ion.composition.get(key)!;
    if (n <= 0) continue;
    const lab = /^\^(\d+)(.+)$/.exec(key);
    if (lab) {
      fixed += n * labelMass(lab[2], +lab[1]);
      continue;
    }
    const iso = naturalIsotopes(key);
    if (!iso) continue; // pseudo-atoms (R, X...) carry no mass
    const dist = elementDistribution(iso, n, minRel * 1e-3).map((d) => ({
      mass: d.mass,
      p: d.p,
      label: d.counts
        .map((c, i) => (i > 0 && c ? `${iso[i].a}${key}${c > 1 ? c : ''}` : ''))
        .filter(Boolean)
        .join(' '),
    }));
    const next: typeof acc = [];
    for (const x of acc) for (const y of dist) next.push({ mass: x.mass + y.mass, p: x.p * y.p, label: x.label && y.label ? `${x.label} ${y.label}` : x.label || y.label });
    let max = 0;
    for (const x of next) max = Math.max(max, x.p);
    acc = next.filter((x) => x.p >= max * minRel * 1e-2);
    if (acc.length > maxPeaks * 4) acc = acc.sort((a, b) => b.p - a.p).slice(0, maxPeaks * 4);
  }
  let max = 0;
  for (const x of acc) max = Math.max(max, x.p);
  let out = acc.filter((x) => x.p >= max * minRel);
  if (out.length > maxPeaks) out = out.sort((a, b) => b.p - a.p).slice(0, maxPeaks);
  const zAbs = Math.abs(ion.z) || 1;
  return out
    .map((x) => ({ mz: (x.mass + fixed - ion.z * ELECTRON_MASS) / zAbs, p: x.p, label: x.label }))
    .sort((a, b) => a.mz - b.mz);
}

/** m/z of the monoisotopic ion (most abundant isotope of every element). */
export function monoisotopicMz(ion: Ion): number {
  let m = 0;
  for (const [key, n] of ion.composition) {
    const lab = /^\^(\d+)(.+)$/.exec(key);
    if (lab) m += n * labelMass(lab[2], +lab[1]);
    else m += n * (naturalIsotopes(key)?.[0].mass ?? 0);
  }
  return (m - ion.z * ELECTRON_MASS) / (Math.abs(ion.z) || 1);
}

// ---------------------------------------------------------------- instrument

export interface Peak {
  mz: number;
  /** Relative intensity, the highest peak = 100. */
  rel: number;
  /** Isotopologue that contributes most (see Stick.label). */
  label: string;
  /** Other isotopologues merged into this peak at the given resolution. */
  merged: number;
  /** Species of the stick that contributes most (see Stick.species). */
  species?: number;
}

export interface Spectrum {
  /** Profile points [m/z, relative intensity 0..100]; empty for infinite resolution. */
  profile: [number, number][];
  /** Centroided peaks as the instrument would report them. */
  peaks: Peak[];
  /** Factor from a stick's probability to the profile's 0..100 scale (an isolated stick reaches p · stickScale). */
  stickScale: number;
}

/**
 * What a mass spectrometer with resolving power R (m/Δm, FWHM, taken as constant across the
 * pattern) would show: Gaussian peak profile and the centroid of every resolved peak.
 * R = Infinity gives the fine-structure sticks themselves.
 */
export function simulate(sticks: Stick[], resolution: number, minRel = 0.01): Spectrum {
  if (!sticks.length) return { profile: [], peaks: [], stickScale: 0 };
  const pMax = Math.max(...sticks.map((s) => s.p));
  if (!Number.isFinite(resolution)) {
    const peaks = sticks
      .map((s) => ({ mz: s.mz, rel: (100 * s.p) / pMax, label: s.label, merged: 0, species: s.species }))
      .filter((s) => s.rel >= minRel);
    return { profile: [], peaks, stickScale: 100 / pMax };
  }
  const sigmaAt = (mz: number) => mz / resolution / (2 * Math.sqrt(2 * Math.LN2));
  // Sample only around the sticks: merged windows of ±5σ, steps of σ/6.
  const windows: [number, number][] = [];
  for (const s of sticks) {
    if (s.p < pMax * 1e-5) continue;
    const w = 5 * sigmaAt(s.mz);
    const last = windows[windows.length - 1];
    if (last && s.mz - w <= last[1]) last[1] = Math.max(last[1], s.mz + w);
    else windows.push([s.mz - w, s.mz + w]);
  }
  const profile: [number, number][] = [];
  let lo = 0;
  for (const [a, b] of windows) {
    const sigma = sigmaAt((a + b) / 2);
    const step = sigma / 6;
    if (profile.length) profile.push([a, 0]);
    for (let x = a; x <= b + step / 2; x += step) {
      while (lo < sticks.length && sticks[lo].mz < x - 6 * sigma) lo++;
      let y = 0;
      for (let i = lo; i < sticks.length && sticks[i].mz <= x + 6 * sigma; i++) {
        const d = (x - sticks[i].mz) / sigma;
        y += sticks[i].p * Math.exp(-0.5 * d * d);
      }
      profile.push([x, y]);
    }
  }
  let yMax = 0;
  for (const [, y] of profile) yMax = Math.max(yMax, y);
  for (const pt of profile) pt[1] = (100 * pt[1]) / yMax;
  // Centroids: local maxima, refined by a parabola through three points.
  const peaks: Peak[] = [];
  for (let i = 1; i < profile.length - 1; i++) {
    const [, y0] = profile[i - 1];
    const [x1, y1] = profile[i];
    const [x2, y2] = profile[i + 1];
    if (!(y1 > y0 && y1 >= y2) || y1 < minRel) continue;
    const den = y0 - 2 * y1 + y2;
    const off = den ? (0.5 * (y0 - y2)) / den : 0;
    const mz = x1 + off * (x2 - x1);
    const rel = y1 - 0.25 * (y0 - y2) * off;
    // Isotopologues within one FWHM are not resolved from this peak.
    const fwhm = mz / resolution;
    const near = sticks.filter((s) => Math.abs(s.mz - mz) <= fwhm);
    const top = near.reduce<Stick | null>((b, s) => (!b || s.p > b.p ? s : b), null);
    // Merged count within the same species only (a fragment next to the parent is not an isotopologue of it).
    const sp = top?.species;
    peaks.push({ mz, rel, label: top?.label ?? '', merged: Math.max(0, near.filter((s) => s.p >= pMax * 1e-4 && s.species === sp).length - 1), species: sp });
  }
  return { profile, peaks, stickScale: 100 / yMax };
}
