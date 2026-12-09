import { distToArrow } from '../render/arrows';
import { curvePartAt } from '../render/curves';
import { shapePartAt } from '../render/shapes';
import { bracketDistance, distToSegment, type Molecule, type Point } from '../model/molecule';

const ATOM_RADIUS = 0.32;
const BOND_RADIUS = 0.18;
const STEP = 0.08;

/** Removes a bond and any plain carbon it leaves without connections. */
export function removeBondTidy(mol: Molecule, id: number): void {
  const b = mol.bonds.get(id);
  if (!b) return;
  mol.removeBond(id);
  for (const aid of [b.a, b.b]) {
    const a = mol.atoms.get(aid);
    if (a && a.el === 'C' && !a.charge && !a.isotope && mol.bondsOf(aid).length === 0 && mol.hapticsOf(aid).length === 0) {
      mol.removeAtom(aid);
    }
  }
}

/** Erases everything within reach of point p. Returns true if anything was removed. */
export function eraseAt(mol: Molecule, p: Point): boolean {
  let changed = false;
  for (const a of [...mol.atoms.values()]) {
    if (Math.hypot(a.x - p.x, a.y - p.y) < ATOM_RADIUS) {
      mol.removeAtom(a.id);
      changed = true;
    }
  }
  for (const b of [...mol.bonds.values()]) {
    if (!mol.bonds.has(b.id)) continue;
    if (distToSegment(p, mol.atom(b.a), mol.atom(b.b)) < BOND_RADIUS) {
      removeBondTidy(mol, b.id);
      changed = true;
    }
  }
  for (const h of [...mol.haptics.values()]) {
    if (distToSegment(p, mol.atom(h.metal), mol.centroid(h.atoms)) < 0.15) {
      mol.removeHaptic(h.id);
      changed = true;
    }
  }
  for (const c of [...mol.curves.values()]) {
    if (curvePartAt(mol, c, p, 0.12)) {
      mol.curves.delete(c.id);
      changed = true;
    }
  }
  for (const sh of [...mol.shapes.values()]) {
    // Only the outline: rubbing over the inside of a filled frame keeps it.
    if (shapePartAt({ ...sh, fill: undefined }, p, 0.12)) {
      mol.shapes.delete(sh.id);
      changed = true;
    }
  }
  for (const ar of [...mol.arrows.values()]) {
    if (distToArrow(ar, p) < BOND_RADIUS) {
      mol.arrows.delete(ar.id);
      changed = true;
    }
  }
  for (const br of [...mol.brackets.values()]) {
    if (bracketDistance(br, p) < BOND_RADIUS) {
      mol.brackets.delete(br.id);
      changed = true;
    }
  }
  return changed;
}

/** Erases everything the eraser touches on its way from `from` to `to` (sampled so fast moves skip nothing). */
export function eraseAlong(mol: Molecule, from: Point, to: Point): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / STEP));
  let changed = false;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (eraseAt(mol, { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t })) changed = true;
  }
  return changed;
}
