import { allowedValences, element, isElementSymbol, isMetal, isotopeMass } from './elements';
import { abbreviation, isParsed } from './abbreviations';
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

/**
 * Settings → Hydrogens (Leon 2026-12-15): whether newly drawn carbon atoms and heteroatoms are
 * saturated with hydrogen automatically. Off: a new atom gets H count 0, so it is drawn with
 * its label (C, O: explicitly no hydrogen) and formula, masses and SMILES count no H for it.
 * A bare skeletal vertex always means a carbon saturated with H. Atoms already drawn keep
 * their hydrogens when the setting changes.
 */
let autoH = { carbon: true, hetero: true };
export function setAutoHydrogens(s: { carbon: boolean; hetero: boolean }): void {
  autoH = { ...s };
}
/** H count for a new atom of element `el` drawn now: 0 where automatic saturation is off, else automatic (undefined). */
export function newAtomHCount(el: string): number | undefined {
  if (isMetal(el) || !isElementSymbol(el)) return undefined;
  return (el === 'C' ? autoH.carbon : autoH.hetero) ? undefined : 0;
}

export function implicitHydrogens(mol: Molecule, atom: Atom): number {
  // A group abbreviation carries its own hydrogens (see formula()); none are drawn.
  if (atom.abbr) return 0;
  if (atom.hCount !== undefined) return atom.hCount;
  const valences = allowedValences(atom.el, atom.charge);
  if (!valences) return 0;
  const used = valenceUsed(mol, atom.id) + (atom.radical ?? 0);
  const v = valences.find((x) => x >= used);
  return v === undefined ? 0 : v - used;
}

/** True when an atom exceeds every allowed valence (drawn with a warning). */
export function isOverValent(mol: Molecule, atom: Atom): boolean {
  // Abbreviated groups (all single-attachment) take exactly one bond.
  if (atom.abbr) {
    const g = abbreviation(atom.abbr);
    const used = valenceUsed(mol, atom.id);
    // A composite label must be saturated exactly by its bonds (COCH3 with one bond is not).
    if (g && isParsed(g)) return g.bondOptions !== null && used > 0 && !g.bondOptions.includes(used);
    return used > 1;
  }
  const valences = allowedValences(atom.el, atom.charge);
  if (!valences) return false;
  // Unpaired electrons and explicitly set hydrogens take valence too (CH5 or a radical on a
  // saturated carbon are just as wrong as a fifth bond).
  return valenceUsed(mol, atom.id) + (atom.radical ?? 0) + (atom.hCount ?? 0) > valences[valences.length - 1];
}

/** One valence problem: the atom, its label and what it carries against what it may carry. */
export interface ValenceProblem {
  atom: number;
  label: string;
  used: number;
  max: number | null;
}

/** All atoms that break the valence rules, for the editor's warning line. */
export function valenceProblems(mol: Molecule): ValenceProblem[] {
  const out: ValenceProblem[] = [];
  for (const a of mol.atoms.values()) {
    if (!isOverValent(mol, a)) continue;
    const v = a.abbr ? null : allowedValences(a.el, a.charge);
    out.push({
      atom: a.id,
      label: a.abbr ?? a.el,
      used: valenceUsed(mol, a.id) + (a.abbr ? 0 : (a.radical ?? 0) + (a.hCount ?? 0)),
      max: v ? v[v.length - 1] : null,
    });
  }
  return out;
}

/** Short English sentence for the warning line, or '' when everything is fine. */
export function valenceMessage(problems: ValenceProblem[]): string {
  if (!problems.length) return '';
  const labels = [...new Set(problems.map((p) => p.label))].slice(0, 4).join(', ');
  const n = problems.length;
  return `Valence ${n === 1 ? 'problem' : 'problems'} at ${n} ${n === 1 ? 'atom' : 'atoms'} (${labels}), marked red in the drawing.`;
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
      if (isParsed(group)) {
        // A composite label lists all its atoms; its charge is the charge of the whole group.
        charge += group.charge;
        continue;
      }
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

/** Hill formula in label markup: C_{9}H_{8}O_{4}, isotopes as ^{13}C, charge as ^{2+}. */
export function formulaMarkup(parts: [string, number][], charge: number): string {
  const body = parts
    .map(([k, n]) => {
      const m = /^\^(\d+)(.+)$/.exec(k);
      return (m ? `^{${m[1]}}${m[2]}` : k) + (n > 1 ? `_{${n}}` : '');
    })
    .join('');
  const q = charge ? `^{${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '−'}}` : '';
  return body + q;
}

/** Valence electrons of main-group elements that can carry lone pairs. */
const VALENCE_ELECTRONS: Record<string, number> = {
  B: 3, Al: 3, Ga: 3, In: 3, Tl: 3,
  C: 4, Si: 4, Ge: 4, Sn: 4, Pb: 4,
  N: 5, P: 5, As: 5, Sb: 5, Bi: 5,
  O: 6, S: 6, Se: 6, Te: 6,
  F: 7, Cl: 7, Br: 7, I: 7, At: 7,
  He: 2, Ne: 8, Ar: 8, Kr: 8, Xe: 8,
};

/**
 * Number of lone pairs on a main-group atom: the non-bonding valence electrons left after
 * bonds, hydrogens, charge and unpaired electrons, in pairs. A donor gives one pair to each
 * dative bond. Atoms in η-bound π systems and group abbreviations have none drawn.
 */
export function lonePairCount(mol: Molecule, atom: Atom): number {
  const v = VALENCE_ELECTRONS[atom.el];
  if (v === undefined || atom.abbr || mol.hapticsOf(atom.id).length) return 0;
  let e = v - atom.charge - implicitHydrogens(mol, atom) - (atom.radical ?? 0);
  for (const b of mol.bondsOf(atom.id)) {
    if (b.kind === 'covalent') e -= b.order;
    else if (b.kind === 'dative' && b.a === atom.id) e -= 2;
  }
  return Math.max(0, Math.floor(e / 2));
}

/**
 * Whether an atom's charge is shown as a formal charge (circled ⊕ ⊖) or an ionic charge (+ −).
 * Set per atom; automatically, a charge is formal when the atom's bonded structure is neutral
 * overall (nitro groups, N-oxides, ylides, zwitterions) and ionic otherwise (free ions, salts,
 * carboxylates, ammonium ions).
 */
export function chargeKind(mol: Molecule, atom: Atom): 'formal' | 'ionic' {
  if (atom.chargeKind) return atom.chargeKind;
  if (!mol.bondsOf(atom.id).length) return 'ionic';
  const seen = new Set([atom.id]);
  const todo = [atom.id];
  let net = 0;
  while (todo.length) {
    const id = todo.pop()!;
    net += mol.atom(id).charge;
    for (const n of mol.neighbors(id)) if (!seen.has(n.id)) (seen.add(n.id), todo.push(n.id));
  }
  return net === 0 ? 'formal' : 'ionic';
}
