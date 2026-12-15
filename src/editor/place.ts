import { dist, type Atom, type Molecule, type Point } from '../model/molecule';
import { addRing, applyBondTool, freeDirection, nearestAtom, type BondTool } from './sketch';

/**
 * Placing rings, bonds and templates with a click or tap, and aiming them: the attachment angle
 * is turned in fixed steps (mouse wheel with Shift, or Tab) or follows a drag (fingers, pen).
 * The same functions make the ghost preview (on a copy of the drawing) and the real change.
 */

/** One step of the attachment angle at normal zoom (30°, the angle grid). */
export const ATTACH_STEP = Math.PI / 6;

/**
 * Step of the attachment angle at a zoom level (1 = normal): finer when zoomed in, so that
 * a closer look also allows a finer choice (30°, 15° from 1.5×, 5° from 3×).
 */
export function attachStep(zoom: number): number {
  return zoom >= 3 ? Math.PI / 36 : zoom >= 1.5 ? Math.PI / 12 : ATTACH_STEP;
}

/**
 * How a placement is aimed: `angle` (radians) added to the automatic choice, `flip` to put a
 * fused ring on the other side of its bond, or `towards` a point (drag; 30° grid).
 */
export interface Aim {
  angle?: number;
  flip?: boolean;
  towards?: Point;
  /** Grid a drag direction snaps to (default 30°; finer when zoomed in). */
  grid?: number;
}

/** What is under the click: an atom, a bond, or nothing. */
export type PlaceHit = { type: 'atom'; id: number } | { type: 'bond'; id: number } | null;

/** Angle snapped to a grid (default the 30° grid). */
export function snapAngle(a: number, grid = ATTACH_STEP): number {
  return Math.round(a / grid) * grid;
}

/** Direction from `from` to `to`, snapped to the grid. */
function aimAngle(from: Point, to: Point, grid?: number): number {
  return snapAngle(Math.atan2(to.y - from.y, to.x - from.x), grid);
}

/** Direction a ring leaves an atom by default: away from its neighbours. */
function ringDirection(mol: Molecule, v: Atom): number {
  const nb = mol.neighbors(v.id);
  if (!nb.length) return -Math.PI / 2;
  return Math.atan2(nb.reduce((s, a) => s + (v.y - a.y), 0), nb.reduce((s, a) => s + (v.x - a.x), 0));
}

/**
 * Places a ring of `n` atoms: on an atom (attached by a vertex), fused onto a bond (on the side
 * away from the substituents; `flip` or a drag to the other side puts it there), or free with its
 * centre at `p` (turned by `angle`). `unsaturated`: alternating double bonds where possible.
 */
export function placeRing(mol: Molecule, n: number, unsaturated: boolean, hit: PlaceHit, p: Point, aim: Aim = {}): Atom[] {
  const turn = aim.angle ?? 0;
  let atoms: Atom[];
  if (hit?.type === 'atom') {
    const v = mol.atom(hit.id);
    const ang = aim.towards && dist(aim.towards, v) > 0.3 ? aimAngle(v, aim.towards, aim.grid) : ringDirection(mol, v) + turn;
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
      if (aim.flip) dir = -dir;
    }
    atoms = addRing(mol, n, { edge: [pa, pb], towards: { x: m.x + nx * dir, y: m.y + ny * dir } });
  } else {
    const rotate = aim.towards && dist(aim.towards, p) > 0.3 ? aimAngle(p, aim.towards, aim.grid) + Math.PI / 2 : turn;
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
 * Adds a bond: from an atom in its best free direction (turned by `angle`, or towards a drag),
 * or a new bond at an empty spot (−30° by default). Returns the atoms of the new bond.
 */
export function placeBond(mol: Molecule, hitAtom: number | null, p: Point, tool: BondTool, aim: Aim = {}): [Atom, Atom] {
  const turn = aim.angle ?? 0;
  if (hitAtom !== null) {
    const a = mol.atom(hitAtom);
    const ang = aim.towards && dist(aim.towards, a) > 0.3 ? aimAngle(a, aim.towards, aim.grid) : freeDirection(mol, a) + turn;
    const q = { x: a.x + Math.cos(ang), y: a.y + Math.sin(ang) };
    const target = nearestAtom(mol, q, 0.3, new Set([a.id])) ?? mol.addAtom('C', q.x, q.y);
    applyBondTool(mol.addBond(a.id, target.id), tool);
    return [a, target];
  }
  const ang = aim.towards && dist(aim.towards, p) > 0.3 ? aimAngle(p, aim.towards, aim.grid) : -Math.PI / 6 + turn;
  const a = mol.addAtom('C', p.x, p.y);
  const b = mol.addAtom('C', p.x + Math.cos(ang), p.y + Math.sin(ang));
  applyBondTool(mol.addBond(a.id, b.id), tool);
  return [a, b];
}

/**
 * Places a template (a copy of `part`) with its centre at `p`, turned by `angle` or by the
 * direction of a drag. Atoms turn; brackets, texts, arrows and shapes move with their centre.
 * Returns the ids of the new atoms.
 */
export function placePart(mol: Molecule, part: Molecule, p: Point, aim: Aim = {}): number[] {
  const atoms = [...part.atoms.values()];
  if (!atoms.length) return [];
  const xs = atoms.map((a) => a.x);
  const ys = atoms.map((a) => a.y);
  const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const ang = aim.towards && dist(aim.towards, p) > 0.3 ? aimAngle(p, aim.towards, aim.grid) : aim.angle ?? 0;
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

/** Drag length (bond lengths) from an atom beyond which the ring tool links a new ring by a bond instead of aiming a spiro ring. */
export const LINK_DRAG = 1.2;

/**
 * Ring tool, pressed on an atom and dragged away (Leon 2026-12-15): a new ring joined to the
 * atom by one bond, in the direction of the drag (on the grid), with standard bond lengths.
 * Returns the ring atoms.
 */
export function placeLinkedRing(mol: Molecule, n: number, unsaturated: boolean, fromId: number, towards: Point, grid?: number): Atom[] {
  const a = mol.atom(fromId);
  const ang = aimAngle(a, towards, grid);
  const [c, s] = [Math.cos(ang), Math.sin(ang)];
  const v = mol.addAtom('C', a.x + c, a.y + s);
  mol.addBond(a.id, v.id);
  return placeRing(mol, n, unsaturated, { type: 'atom', id: v.id }, v, { towards: { x: v.x + 2 * c, y: v.y + 2 * s } });
}

/** Centre-to-atom distance below which the ring tool does not bond a free ring to an atom (it would touch it). */
export function ringRadius(n: number): number {
  return 1 / (2 * Math.sin(Math.PI / n));
}

/**
 * Ring tool, pressed on an empty spot and dragged onto an atom (Leon 2026-12-15): a free ring
 * centred at the press, one vertex turned towards the atom and bonded to it directly. Returns
 * the ring atoms, or null when the atom is too close for a bond.
 */
export function placeRingToAtom(mol: Molecule, n: number, unsaturated: boolean, center: Point, targetId: number): Atom[] | null {
  const t = mol.atom(targetId);
  if (dist(center, t) < ringRadius(n) + 0.5) return null;
  const ang = Math.atan2(t.y - center.y, t.x - center.x);
  const atoms = placeRing(mol, n, unsaturated, null, center, { angle: ang + Math.PI / 2 });
  if (atoms[0].id !== t.id && !mol.bondBetween(atoms[0].id, t.id)) mol.addBond(atoms[0].id, t.id);
  return atoms;
}
