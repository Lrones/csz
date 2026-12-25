import { formula, implicitHydrogens, valenceUsed } from '../model/chemistry';
import { components } from '../model/layout';
import type { Molecule } from '../model/molecule';
import { compositionOf, ionFormula, type Composition } from './mass-spectrum';

/**
 * HRMS fragments from bonds the user marks as possible cleavage sites (Leon 2026-12-14): every
 * combination of the marked bonds (2^n) is cut, the pieces are the fragments. Pieces with the
 * same formula are listed once, with all the places they come from. A fragment keeps the
 * hydrogens its atoms have in the whole structure; optionally one hydrogen more or less at a
 * cleavage site (H transfer, e.g. McLafferty). No intensities.
 */

/** At most this many marked bonds (2^12 = 4096 combinations). */
export const MAX_CUTS = 12;

export interface FragmentPlace {
  /** Atom ids of the piece. */
  atoms: number[];
  /** Marked bonds cut at the piece's edge. */
  cuts: number[];
}

export interface Fragment {
  /** Composition of the neutral piece (charge as drawn), H shift applied. */
  composition: Composition;
  charge: number;
  /** Hydrogens added (+1) or removed (−1) at a cleavage site; 0 = as in the structure. */
  hShift: number;
  /** Formula with charge, e.g. "C7H7O" or "C6H5+". */
  formula: string;
  /** The whole structure (no marked bond cut at its edge). */
  intact: boolean;
  /** Where the piece comes from (several places for the same formula). */
  places: FragmentPlace[];
}

export interface FragmentResult {
  fragments: Fragment[];
  /** Number of cut combinations tried. */
  combinations: number;
  /** Marked bonds used (those still in the drawing, at most MAX_CUTS). */
  cuts: number[];
}

/**
 * The two sides of a cleavage site: a bond (its two atoms) or an η bond (the metal, and the
 * bound π system as a whole: cutting it takes off the whole ligand, e.g. Cp from ferrocene).
 */
export function cutSides(mol: Molecule, id: number): [number, number] | null {
  const b = mol.bonds.get(id);
  if (b) return [b.a, b.b];
  const h = mol.haptics.get(id);
  return h && h.atoms.length ? [h.metal, h.atoms[0]] : null;
}

/** True for an id that can be marked as a cleavage site (a bond or an η bond of the drawing). */
export function isCutSite(mol: Molecule, id: number): boolean {
  return mol.bonds.has(id) || mol.haptics.has(id);
}

export function fragmentsOf(mol: Molecule, marked: Iterable<number>, opts: { hShift?: boolean } = {}): FragmentResult {
  const cuts = [...new Set(marked)].filter((id) => isCutSite(mol, id)).slice(0, MAX_CUTS);
  if (!cuts.length) return { fragments: [], combinations: 0, cuts };
  // Only the structures that hold a marked bond.
  const pieces = components(mol, mol.atoms.keys());
  const pieceOf = new Map<number, number>();
  pieces.forEach((ids, i) => ids.forEach((id) => pieceOf.set(id, i)));
  const used = new Set(cuts.map((id) => pieceOf.get(cutSides(mol, id)![0])!));
  const keep = pieces.filter((_, i) => used.has(i)).flat();
  // Hydrogens fixed as in the whole structure, so a cut adds none.
  const base = mol.subset(keep);
  base.brackets.clear();
  for (const a of base.atoms.values()) if (!a.abbr && a.hCount === undefined) a.hCount = implicitHydrogens(mol, mol.atom(a.id));
  const n = cuts.length;
  const seen = new Map<string, FragmentPlace>();
  for (let mask = 0; mask < 1 << n; mask++) {
    const removed = cuts.filter((_, i) => mask & (1 << i));
    const cutMol = base.clone();
    for (const id of removed) {
      if (cutMol.bonds.has(id)) cutMol.removeBond(id);
      else cutMol.haptics.delete(id);
    }
    for (const ids of components(cutMol, cutMol.atoms.keys())) {
      const key = [...ids].sort((x, y) => x - y).join(',');
      if (seen.has(key)) continue;
      const inside = new Set(ids);
      // Marked bonds at the edge of this piece (one end inside), cut or not in this combination.
      const edge = cuts.filter((id) => {
        const [a, b] = cutSides(mol, id)!;
        return inside.has(a) !== inside.has(b);
      });
      seen.set(key, { atoms: [...ids].sort((x, y) => x - y), cuts: edge });
    }
  }
  const byFormula = new Map<string, Fragment>();
  const add = (composition: Composition, charge: number, hShift: number, intact: boolean, place: FragmentPlace) => {
    const f = ionFormula(composition, charge) + `|${hShift}`;
    let hit = byFormula.get(f);
    if (!hit) {
      hit = { composition, charge, hShift, formula: ionFormula(composition, charge), intact, places: [] };
      byFormula.set(f, hit);
    }
    hit.intact ||= intact;
    hit.places.push(place);
  };
  for (const place of seen.values()) {
    const sub = base.subset(place.atoms);
    const f = formula(sub);
    const comp = compositionOf(f.parts);
    // A group abbreviation cut off on its own gets no extra H (formula() treats it as the free molecule).
    for (const a of sub.atoms.values()) if (a.abbr && valenceUsed(sub, a.id) === 0 && valenceUsed(base, a.id) > 0) comp.set('H', (comp.get('H') ?? 0) - 1);
    if ((comp.get('H') ?? 0) <= 0) comp.delete('H');
    const intact = place.cuts.length === 0;
    add(comp, f.charge, 0, intact, place);
    if (opts.hShift && !intact) {
      for (const d of [1, -1]) {
        const c: Composition = new Map(comp);
        const h = (c.get('H') ?? 0) + d;
        if (h < 0) continue;
        if (h === 0) c.delete('H');
        else c.set('H', h);
        add(c, f.charge, d, false, place);
      }
    }
  }
  return { fragments: [...byFormula.values()], combinations: 1 << n, cuts };
}
