import type { BondStereo, Molecule, Point } from '../model/molecule';

/**
 * Pseudo-3D rotation of a selection: the atoms turn about an axis lying in the drawing plane
 * through the pivot and are projected straight back onto the plane (orthographic). Each atom
 * keeps a depth `z` (model units, towards the viewer positive). Flat drawings start at z = 0;
 * the wide end of a wedge starts in front of its stereocentre, of a hash behind it. Because a
 * rotation never changes the configuration, a wedge whose wide end turns behind its narrow end
 * becomes a hash and vice versa (R/S stay as drawn).
 */

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** How far in front of (wedge) or behind (hash) its stereocentre a wedge's wide end starts. */
const WEDGE_DEPTH = 0.75;

/** Start positions in 3D of these atoms: their stored depth, else one derived from wedges. */
export function startDepths(mol: Molecule, ids: Iterable<number>): Map<number, Point3> {
  const out = new Map<number, Point3>();
  const set = new Set(ids);
  for (const id of set) {
    const a = mol.atoms.get(id);
    if (a) out.set(id, { x: a.x, y: a.y, z: a.z ?? 0 });
  }
  for (const b of mol.bonds.values()) {
    if (b.order !== 1 || (b.stereo !== 'wedge' && b.stereo !== 'hash')) continue;
    const wide = out.get(b.b);
    const narrow = mol.atoms.get(b.a);
    if (!wide || !narrow || mol.atom(b.b).z !== undefined) continue;
    // A wide end that carries more of the structure (a ring atom) stays in the plane: only a
    // terminal substituent is lifted, so rings keep their shape.
    if (mol.bondsOf(b.b).length > 1) continue;
    wide.z = (narrow.z ?? 0) + (b.stereo === 'wedge' ? WEDGE_DEPTH : -WEDGE_DEPTH);
  }
  return out;
}

/** Rotates p about the in-plane unit axis (ax, ay, 0) through `pivot` by `angle` (radians). */
export function rotateAbout(p: Point3, pivot: Point, axis: Point, angle: number): Point3 {
  const v = { x: p.x - pivot.x, y: p.y - pivot.y, z: p.z };
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const k = { x: axis.x, y: axis.y, z: 0 };
  const dot = k.x * v.x + k.y * v.y;
  // Rodrigues: v cos + (k × v) sin + k (k·v)(1 − cos).
  const cross = { x: k.y * v.z, y: -k.x * v.z, z: k.x * v.y - k.y * v.x };
  return {
    x: pivot.x + v.x * c + cross.x * s + k.x * dot * (1 - c),
    y: pivot.y + v.y * c + cross.y * s + k.y * dot * (1 - c),
    z: v.z * c + cross.z * s,
  };
}

/**
 * Axis and angle from a pointer drag (dx, dy in screen px): the axis lies across the drag, so
 * the near side follows the pointer; one degree per pixel. Drags close to horizontal or
 * vertical turn exactly about the vertical or horizontal axis.
 */
export function dragRotation(dx: number, dy: number, snapDeg = 15): { axis: Point; angle: number } {
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return { axis: { x: 0, y: 1 }, angle: 0 };
  let dir = Math.atan2(dy, dx);
  const step = Math.PI / 2;
  const near = Math.round(dir / step) * step;
  if (Math.abs(dir - near) < (snapDeg * Math.PI) / 180) dir = near;
  // Dragging right turns about the vertical axis so that the right side goes back.
  const axis = { x: -Math.sin(dir), y: Math.cos(dir) };
  return { axis, angle: (len * Math.PI) / 180 };
}

/**
 * Wedges and hashes after a 3D rotation: once the drawing plane is turned so far that its
 * back faces the viewer (the plane's normal points away, `normalZ` < 0), every wedge becomes a
 * hash and vice versa, so that the configuration stays as drawn. `start`: the stereo bonds of
 * the turned atoms with their stereo before the rotation.
 */
export function stereoStart(mol: Molecule, ids: Set<number>): Map<number, BondStereo> {
  const out = new Map<number, BondStereo>();
  for (const b of mol.bonds.values()) {
    if (b.order !== 1 || (b.stereo !== 'wedge' && b.stereo !== 'hash')) continue;
    if (ids.has(b.a) && ids.has(b.b)) out.set(b.id, b.stereo);
  }
  return out;
}

export function applyStereo(mol: Molecule, start: Map<number, BondStereo>, normalZ: number): void {
  for (const [id, st] of start) {
    const b = mol.bonds.get(id);
    if (b) b.stereo = normalZ < 0 ? (st === 'wedge' ? 'hash' : 'wedge') : st;
  }
}

/** Writes rotated positions back to the atoms (depth kept unless it is ~0). */
export function placeAtoms(mol: Molecule, pos: Map<number, Point3>): void {
  for (const [id, p] of pos) {
    const a = mol.atoms.get(id);
    if (!a) continue;
    a.x = p.x;
    a.y = p.y;
    if (Math.abs(p.z) > 1e-4) a.z = Math.round(p.z * 1e4) / 1e4;
    else delete a.z;
  }
}
