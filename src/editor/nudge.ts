import type { Molecule, Point } from '../model/molecule';

/**
 * Moving a single atom (label) with shift: its bond snaps to the angle grid. The bond keeps the
 * length the pointer gives; only its direction is rounded. With several bonds, the bond whose
 * snapped position lies closest to where the atom would go wins.
 */
export function snapToBondGrid(mol: Molecule, atomId: number, raw: Point, stepDeg: number): Point {
  const step = (stepDeg * Math.PI) / 180;
  let best: Point | null = null;
  let bestD = Infinity;
  for (const n of mol.neighbors(atomId)) {
    const len = Math.hypot(raw.x - n.x, raw.y - n.y);
    if (len < 1e-6) continue;
    const ang = Math.round(Math.atan2(raw.y - n.y, raw.x - n.x) / step) * step;
    const q = { x: n.x + Math.cos(ang) * len, y: n.y + Math.sin(ang) * len };
    const d = Math.hypot(q.x - raw.x, q.y - raw.y);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best ?? raw;
}

/**
 * Shift + arrow key on a single atom: the atom swings around a bonded neighbour to the next
 * angle-grid direction on the side the arrow points to, keeping the bond length. Returns null
 * when the arrow points along the bond (the caller then just moves and snaps the atom).
 */
export function swingOnBondGrid(mol: Molecule, atomId: number, dir: Point, stepDeg: number): Point | null {
  const a = mol.atom(atomId);
  const step = (stepDeg * Math.PI) / 180;
  let best: { p: Point; align: number } | null = null;
  for (const n of mol.neighbors(atomId)) {
    const len = Math.hypot(a.x - n.x, a.y - n.y);
    if (len < 1e-6) continue;
    const ang = Math.atan2(a.y - n.y, a.x - n.x);
    // Tangent of a turn towards larger angles (clockwise on screen, y down).
    const tx = -Math.sin(ang);
    const ty = Math.cos(ang);
    const align = tx * dir.x + ty * dir.y;
    if (Math.abs(align) < 0.2) continue;
    const k = ang / step;
    const next = (align > 0 ? Math.floor(k + 1e-6) + 1 : Math.ceil(k - 1e-6) - 1) * step;
    const p = { x: n.x + Math.cos(next) * len, y: n.y + Math.sin(next) * len };
    if (!best || Math.abs(align) > Math.abs(best.align)) best = { p, align };
  }
  return best?.p ?? null;
}
