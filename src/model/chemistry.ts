import { allowedValences, element, isotopeMass } from './elements';
import { abbreviation } from './abbreviations';
import type { Atom, Molecule } from './molecule';

/**
 * Sum of bond orders that count towards the atom's own valence.
 * - A dative bond counts for neither partner (NH3 stays NH3 in H3N->Pt), nor does a dashed or
 *   dotted bond (hydrogen bond, partial bond).
 * - An η^n attachment counts 1 for an atom drawn without a multiple bond, so the π system
 *   comes out right however it is drawn: Cp with a circle or Kekulé lines is C5H5 either way,
 *   η2-ethylene drawn as C=C stays CH2=CH2, η3-allyl is C3H5.
 */
export function valenceUsed(mol: Molecule, atomId: number): number {
  let sum = 0;
  let multiple = false;
  for (const b of mol.bondsOf(atomId)) {
    if (b.kind !== 'covalent') continue;
    sum += b.order;
    if (b.order > 1) multiple = true;
  }
  if (!multiple && mol.hapticsOf(atomId).length) sum += 1;
  return sum;
}

export function implicitHydrogens(mol: Molecule, atom: Atom): number {
  // A group abbreviation carries its own hydrogens (see formula()); none are drawn.
  if (atom.abbr) return 0;
  if (atom.hCount !== undefined) return atom.hCount;
  const valences = allowedValences(atom.el, atom.charge);
  if (!valences) return 0;
  const used = valenceUsed(mol, atom.id);
  const v = valences.find((x) => x >= used);
  return v === undefined ? 0 : v - used;
}

/** True when an atom exceeds every allowed valence (drawn with a warning). */
export function isOverValent(mol: Molecule, atom: Atom): boolean {
  // Abbreviated groups (all single-attachment) take exactly one bond.
  if (atom.abbr) return valenceUsed(mol, atom.id) > 1;
  const valences = allowedValences(atom.el, atom.charge);
  if (!valences) return false;
  return valenceUsed(mol, atom.id) > valences[valences.length - 1];
}

const ELECTRON_MASS = 0.000548579909;

export interface FormulaResult {
  /** Hill-ordered formula, e.g. "C10H10Fe". Isotopes are written as ^13C. */
  formula: string;
  /** Formula as [symbol-or-isotope, count] pairs in Hill order. */
  parts: [string, number][];
  charge: number;
  /** Average molecular weight (standard atomic weights). */
  mw: number;
  /** Monoisotopic mass of the species; for ions the electron mass is accounted for (m of the ion). */
  exactMass: number;
}

export function formula(mol: Molecule): FormulaResult {
  const counts = new Map<string, number>();
  let mw = 0;
  let exact = 0;
  let charge = 0;
  const add = (key: string, n: number) => counts.set(key, (counts.get(key) ?? 0) + n);
  const addElement = (el: string, n: number) => {
    const info = element(el)!;
    add(el, n);
    mw += n * info.weight;
    exact += n * info.monoisotopic;
  };
  for (const atom of mol.atoms.values()) {
    const group = atom.abbr ? abbreviation(atom.abbr) : undefined;
    if (group) {
      for (const [el, n] of Object.entries(group.formula)) addElement(el, n);
      // A group drawn on its own is the free molecule (OMe alone = methanol).
      if (valenceUsed(mol, atom.id) === 0) addElement('H', 1);
      continue;
    }
    const info = element(atom.el);
    if (!info) continue;
    charge += atom.charge;
    if (atom.isotope) {
      add(`^${atom.isotope}${atom.el}`, 1);
      const m = isotopeMass(atom.el, atom.isotope);
      mw += m;
      exact += m;
    } else {
      add(atom.el, 1);
      mw += info.weight;
      exact += info.monoisotopic;
    }
    const h = implicitHydrogens(mol, atom);
    if (h) {
      add('H', h);
      mw += h * element('H')!.weight;
      exact += h * element('H')!.monoisotopic;
    }
  }
  const bare = (k: string) => k.replace(/^\^\d+/, '');
  const hasC = [...counts.keys()].some((k) => bare(k) === 'C');
  const rank = (k: string) => {
    const s = bare(k);
    if (hasC && s === 'C') return 0;
    if (hasC && s === 'H') return 1;
    return 2;
  };
  const parts = [...counts.entries()].sort(([p], [q]) => {
    const d = rank(p) - rank(q);
    if (d) return d;
    const sp = bare(p);
    const sq = bare(q);
    if (sp !== sq) return sp < sq ? -1 : 1;
    return p.length - q.length; // natural before labelled isotopes
  });
  let text = parts.map(([k, n]) => k + (n > 1 ? n : '')).join('');
  if (charge) text += (Math.abs(charge) > 1 ? Math.abs(charge) : '') + (charge > 0 ? '+' : '−');
  return { formula: text, parts, charge, mw, exactMass: exact - charge * ELECTRON_MASS };
}
