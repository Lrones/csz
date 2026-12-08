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

/** Atoms reachable from `start` through bonds and η bonds, without crossing bond `skip`. */
function reach(mol: Molecule, start: number, skip?: number): Set<number> {
  const seen = new Set([start]);
  const todo = [start];
  while (todo.length) {
    const id = todo.pop()!;
    const next: number[] = [];
    for (const b of mol.bondsOf(id)) if (b.id !== skip) next.push(b.a === id ? b.b : b.a);
    for (const h of mol.haptics.values()) {
      if (h.metal === id) next.push(...h.atoms);
      else if (h.atoms.includes(id)) next.push(h.metal, ...h.atoms);
    }
    for (const n of next) if (!seen.has(n)) (seen.add(n), todo.push(n));
  }
  return seen;
}

/**
 * Aligns a bond with the angle grid. `turn` 0 = to the nearest grid angle, +1/-1 = to the next
 * grid angle clockwise / anticlockwise (screen). `whole` rotates the whole connected structure
 * about the bond's centre; otherwise only the bond turns: the smaller part on one side of it
 * swings about the other end atom (the rest keeps its shape), and a ring bond turns about its
 * centre. Returns false when nothing changed.
 */
/**
 * `whole`: the structure turns as a whole, or only `selected` when the bond lies in that
 * selection (part of a molecule selected).
 */
export function alignBond(
  mol: Molecule,
  bondId: number,
  stepDeg: number,
  whole: boolean,
  turn: 0 | 1 | -1 = 0,
  selected?: ReadonlySet<number>,
): boolean {
  const bond = mol.bonds.get(bondId);
  if (!bond) return false;
  const a = mol.atom(bond.a);
  const b = mol.atom(bond.b);
  const step = (stepDeg * Math.PI) / 180;
  const cur = Math.atan2(b.y - a.y, b.x - a.x);
  const k = cur / step;
  const target = (turn === 0 ? Math.round(k) : turn > 0 ? Math.floor(k + 1e-6) + 1 : Math.ceil(k - 1e-6) - 1) * step;
  const delta = target - cur;
  if (Math.abs(delta) < 1e-9) return false;
  let atoms: Set<number>;
  let pivot: Point;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (whole) {
    atoms = reach(mol, a.id);
    if (selected?.has(a.id) && selected.has(b.id)) atoms = new Set([...atoms].filter((id) => selected.has(id)));
    pivot = mid;
  } else {
    const sideB = reach(mol, b.id, bond.id);
    if (sideB.has(a.id)) {
      atoms = new Set([a.id, b.id]); // ring bond
      pivot = mid;
    } else {
      const sideA = reach(mol, a.id, bond.id);
      // The smaller part swings; the direction a→b turns by delta either way.
      if (sideB.size <= sideA.size) {
        atoms = sideB;
        pivot = { x: a.x, y: a.y };
      } else {
        atoms = sideA;
        pivot = { x: b.x, y: b.y };
      }
    }
  }
  const [c, s] = [Math.cos(delta), Math.sin(delta)];
  for (const id of atoms) {
    const x = mol.atom(id);
    const dx = x.x - pivot.x;
    const dy = x.y - pivot.y;
    [x.x, x.y] = [pivot.x + dx * c - dy * s, pivot.y + dx * s + dy * c];
  }
  return true;
}
