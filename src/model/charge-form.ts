import { allowedValences } from './elements';
import { implicitHydrogens, valenceUsed } from './chemistry';
import type { Atom, Bond, Molecule } from './molecule';

/**
 * Two ways to draw the same group (Leon, reference check B12):
 *
 * - charge-separated: R–N⊕(=O)–O⊖, R2S⊕–O⊖, Ph3P⊕–CH2⊖, R–N=N⊕=N⊖ (IUPAC 2008 GR-1.8 recommends
 *   this for second-row atoms such as N, which cannot take more than four bonds);
 * - double-bond (hypervalent) form: R–N(=O)=O, R2S=O, Ph3P=CH2, R–N=N≡N.
 *
 * The structure in the model stays as it was drawn or imported; a bond with `altForm` is only
 * drawn in the other form. Valence, formula, masses, SMILES and MOL export therefore never see a
 * five-bonded nitrogen, and the switch is undone by clearing the flag.
 */
export type ChargeForm = 'separated' | 'double';

/** Elements that may be drawn with an expanded octet (third row and below). */
const HYPERVALENT = new Set(['P', 'S', 'Se', 'As', 'Cl', 'Br', 'I']);
/** Partners that take the negative charge in the charge-separated form. */
const ACCEPTORS = new Set(['O', 'S', 'Se', 'N', 'C']);
/** Elements a charge-separated pair may consist of (main-group non-metals). */
const PAIR = new Set(['B', 'C', 'N', 'O', 'P', 'S', 'Se', 'As', 'Cl', 'Br', 'I']);

/**
 * The form the bond has in the model, or null when it cannot be switched:
 * - 'separated': a covalent single or double bond between a +1 and a −1 atom;
 * - 'double': a covalent double or triple bond from a neutral hypervalent atom (S, P, I...) to a
 *   neutral O, S, Se, N or C.
 * `pos` is the atom that is (or becomes) positive.
 */
export function modelForm(mol: Molecule, bond: Bond): { form: ChargeForm; pos: number; neg: number } | null {
  if (bond.kind !== 'covalent' || bond.stereo === 'wavy') return null;
  const a = mol.atom(bond.a);
  const b = mol.atom(bond.b);
  if (a.abbr || b.abbr || !PAIR.has(a.el) || !PAIR.has(b.el)) return null;
  if (bond.order < 3 && a.charge * b.charge === -1) {
    return a.charge > 0 ? { form: 'separated', pos: a.id, neg: b.id } : { form: 'separated', pos: b.id, neg: a.id };
  }
  if (bond.order >= 2 && !a.charge && !b.charge) {
    if (hypervalent(mol, a) && ACCEPTORS.has(b.el)) return { form: 'double', pos: a.id, neg: b.id };
    if (hypervalent(mol, b) && ACCEPTORS.has(a.el)) return { form: 'double', pos: b.id, neg: a.id };
  }
  return null;
}

/** A hypervalent element using more than its lowest valence (S in a sulfoxide, P in P=O). */
function hypervalent(mol: Molecule, atom: Atom): boolean {
  if (!HYPERVALENT.has(atom.el)) return false;
  const v = allowedValences(atom.el, 0);
  return !!v && valenceUsed(mol, atom.id) + implicitHydrogens(mol, atom) > v[0];
}

/** The form a bond is drawn in, or null when it cannot be switched. */
export function drawnForm(mol: Molecule, bond: Bond): ChargeForm | null {
  const m = modelForm(mol, bond);
  if (!m) return null;
  return bond.altForm ? (m.form === 'separated' ? 'double' : 'separated') : m.form;
}

/**
 * Switchable bonds of the group an atom belongs to: the bonds of the atom itself, else those of
 * its neighbours (a click on the R carbon of R–NO2 still finds the nitro group). In a nitro
 * group or a sulfone every such bond of the centre is switched together.
 */
export function groupBonds(mol: Molecule, atomId: number): Bond[] {
  const own = (id: number) => mol.bondsOf(id).filter((b) => modelForm(mol, b));
  let bonds = own(atomId);
  // A terminal O⊖ or =O: the group is its centre's.
  if (bonds.length === 1) {
    const centre = bonds[0].a === atomId ? bonds[0].b : bonds[0].a;
    bonds = own(centre);
  }
  if (bonds.length) return bonds;
  const out = new Set<Bond>();
  for (const n of mol.neighbors(atomId)) for (const b of own(n.id)) out.add(b);
  return [...out];
}

/** Switchable bonds among the given atoms (both ends selected). */
export function bondsIn(mol: Molecule, atomIds: Iterable<number>): Bond[] {
  const ids = new Set(atomIds);
  return [...mol.bonds.values()].filter((b) => ids.has(b.a) && ids.has(b.b) && modelForm(mol, b));
}

/** Draws all given bonds in one form: the model form clears the flag, the other sets it. */
export function setForm(mol: Molecule, bonds: Bond[], form: ChargeForm): void {
  for (const b of bonds) {
    const m = modelForm(mol, b);
    if (!m) continue;
    if (m.form === form) delete b.altForm;
    else b.altForm = true;
  }
}

/**
 * The molecule as drawn: every flagged bond in its other form. Hydrogen counts are frozen on the
 * atoms involved, so a ylide CH2⊖ stays CH2 in P=CH2. Returns null when nothing is flagged.
 */
export function drawnMolecule(mol: Molecule): Molecule | null {
  const flagged = [...mol.bonds.values()].filter((b) => b.altForm && modelForm(mol, b));
  if (!flagged.length) return null;
  const out = mol.clone();
  // Decide every change from the model before applying any (a sulfone has two S=O bonds).
  const changes = flagged.map((b) => ({ b, m: modelForm(mol, b)! }));
  for (const { m } of changes) {
    for (const id of [m.pos, m.neg]) {
      const at = out.atom(id);
      if (at.hCount === undefined) at.hCount = implicitHydrogens(mol, mol.atom(id));
    }
  }
  for (const { b, m } of changes) {
    const ob = out.bonds.get(b.id)!;
    const d = m.form === 'separated' ? 1 : -1;
    ob.order = (ob.order + d) as Bond['order'];
    if (ob.order !== 2) delete ob.position;
    delete ob.altForm;
    out.atom(m.pos).charge -= d;
    out.atom(m.neg).charge += d;
  }
  return out;
}
