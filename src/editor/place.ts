import { dist, type Atom, type Molecule, type Point } from '../model/molecule';
import { addRing, applyBondTool, freeDirection, nearestAtom, type BondTool } from './sketch';

/**
 * Placing rings, bonds and templates with a click or tap, and aiming them: the attachment angle
 * is turned in fixed steps (mouse wheel with Shift, or Tab) or follows a drag (fingers, pen).
 * The same functions make the ghost preview (on a copy of the drawing) and the real change.
 */

/** One step of the attachment angle (30°, the angle grid). */
export const ATTACH_STEP = Math.PI / 6;

/** How a placement is aimed: `turn` steps of 30° from the automatic choice, or towards a point (drag). */
export interface Aim {
  turn?: number;
  towards?: Point;
}

/** What is under the click: an atom, a bond, or nothing. */
export type PlaceHit = { type: 'atom'; id: number } | { type: 'bond'; id: number } | null;

/** Angle snapped to the 30° grid. */
export function snapAngle(a: number): number {
  return Math.round(a / ATTACH_STEP) * ATTACH_STEP;
}

/** Direction from `from` to `to`, snapped to the 30° grid. */
function aimAngle(from: Point, to: Point): number {
  return snapAngle(Math.atan2(to.y - from.y, to.x - from.x));
}

/** Direction a ring leaves an atom by default: away from its neighbours. */
function ringDirection(mol: Molecule, v: Atom): number {
  const nb = mol.neighbors(v.id);
  if (!nb.length) return -Math.PI / 2;
  return Math.atan2(nb.reduce((s, a) => s + (v.y - a.y), 0), nb.reduce((s, a) => s + (v.x - a.x), 0));
}

/**
 * Places a ring of `n` atoms: on an atom (attached by a vertex), fused onto a bond (on the side
 * away from the substituents; an odd turn or a drag to the other side flips it), or free with its
 * centre at `p` (turned in 30° steps). `unsaturated`: alternating double bonds where possible.
 */
export function placeRing(mol: Molecule, n: number, unsaturated: boolean, hit: PlaceHit, p: Point, aim: Aim = {}): Atom[] {
  const turn = aim.turn ?? 0;
  let atoms: Atom[];
  if (hit?.type === 'atom') {
    const v = mol.atom(hit.id);
    const ang = aim.towards && dist(aim.towards, v) > 0.3 ? aimAngle(v, aim.towards) : ringDirection(mol, v) + turn * ATTACH_STEP;
    atoms = addRing(mol, n, { vertex: v, towards: { x: v.x + Math.cos(ang), y: v.y + Math.sin(ang) } });
  } else if (hit?.type === 'bond') {
    const b = mol.bonds.get(hit.id)!;
    const pa = mol.atom(b.a);
    const pb = mol.atom(b.b);
    const m = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
    const nx = -(pb.y - pa.y);
    const ny = pb.x - pa.x;
    let dir: number;
    if (aim.towards && dist(aim.towards, m) > 0.15) dir = (aim.towards.x - m.x) * nx + (aim.towards.y - m.y) * ny >= 0 ? 1 : -1;
    else {
      // Fuse on the side away from the existing substituents.
      const others = [...mol.neighbors(b.a), ...mol.neighbors(b.b)].filter((x) => x.id !== b.a && x.id !== b.b);
      const side = others.reduce((s, o) => s + Math.sign((o.x - m.x) * nx + (o.y - m.y) * ny), 0);
      dir = side > 0 ? -1 : 1;
      if (Math.abs(turn) % 2 === 1) dir = -dir;
    }
    atoms = addRing(mol, n, { edge: [pa, pb], towards: { x: m.x + nx * dir, y: m.y + ny * dir } });
  } else {
    const rotate = aim.towards && dist(aim.towards, p) > 0.3 ? aimAngle(p, aim.towards) + Math.PI / 2 : turn * ATTACH_STEP;
    atoms = addRing(mol, n, { center: p, rotate });
  }
  if (unsaturated) {
    for (let i = 0; i < atoms.length; i += 2) {
      const b = mol.bondBetween(atoms[i].id, atoms[(i + 1) % atoms.length].id)!;
      const busy = (id: number) => mol.bondsOf(id).some((x) => x !== b && x.order > 1);
      if (!busy(b.a) && !busy(b.b)) b.order = 2;
    }
  }
  return atoms;
}

/**
 * Adds a bond: from an atom in its best free direction (turned in 30° steps, or towards a drag),
 * or a new bond at an empty spot (−30° by default). Returns the atoms of the new bond.
 */
export function placeBond(mol: Molecule, hitAtom: number | null, p: Point, tool: BondTool, aim: Aim = {}): [Atom, Atom] {
  const turn = aim.turn ?? 0;
  if (hitAtom !== null) {
    const a = mol.atom(hitAtom);
    const ang = aim.towards && dist(aim.towards, a) > 0.3 ? aimAngle(a, aim.towards) : freeDirection(mol, a) + turn * ATTACH_STEP;
    const q = { x: a.x + Math.cos(ang), y: a.y + Math.sin(ang) };
    const target = nearestAtom(mol, q, 0.3, new Set([a.id])) ?? mol.addAtom('C', q.x, q.y);
    applyBondTool(mol.addBond(a.id, target.id), tool);
    return [a, target];
  }
  const ang = aim.towards && dist(aim.towards, p) > 0.3 ? aimAngle(p, aim.towards) : -Math.PI / 6 + turn * ATTACH_STEP;
  const a = mol.addAtom('C', p.x, p.y);
  const b = mol.addAtom('C', p.x + Math.cos(ang), p.y + Math.sin(ang));
  applyBondTool(mol.addBond(a.id, b.id), tool);
  return [a, b];
}

/**
 * Places a template (a copy of `part`) with its centre at `p`, turned in 30° steps or by the
 * direction of a drag. Atoms turn; brackets, texts, arrows and shapes move with their centre.
 * Returns the ids of the new atoms.
 */
export function placePart(mol: Molecule, part: Molecule, p: Point, aim: Aim = {}): number[] {
  const atoms = [...part.atoms.values()];
  if (!atoms.length) return [];
  const xs = atoms.map((a) => a.x);
  const ys = atoms.map((a) => a.y);
  const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const ang = aim.towards && dist(aim.towards, p) > 0.3 ? aimAngle(p, aim.towards) : (aim.turn ?? 0) * ATTACH_STEP;
  const copy = part.clone();
  if (ang) {
    const [cos, sin] = [Math.cos(ang), Math.sin(ang)];
    const turn = (q: { x: number; y: number }) => {
      const [dx, dy] = [q.x - c.x, q.y - c.y];
      return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
    };
    for (const a of copy.atoms.values()) Object.assign(a, turn(a));
    const shift = <T extends { x1: number; y1: number; x2: number; y2: number }>(o: T) => {
      const m = turn({ x: (o.x1 + o.x2) / 2, y: (o.y1 + o.y2) / 2 });
      const [dx, dy] = [m.x - (o.x1 + o.x2) / 2, m.y - (o.y1 + o.y2) / 2];
      o.x1 += dx;
      o.x2 += dx;
      o.y1 += dy;
      o.y2 += dy;
    };
    for (const b of copy.brackets.values()) shift(b);
    for (const s of copy.shapes.values()) shift(s);
    for (const t of copy.texts.values()) Object.assign(t, turn(t));
  }
  return copy.atoms.size ? mol.merge(copy, p.x - c.x, p.y - c.y) : [];
}
