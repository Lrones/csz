import { isMetal } from './elements';
import type { Molecule } from './molecule';

/**
 * Idealised 2D directions (degrees, y down) for common coordination numbers, as they are
 * usually drawn: linear, trigonal planar, square planar, trigonal bipyramid, octahedral.
 */
const IDEAL: Record<number, number[]> = {
  2: [0, 180],
  3: [-90, 30, 150],
  4: [0, 90, 180, 270],
  5: [-90, -18, 54, 126, 198],
  6: [-90, -30, 30, 90, 150, 210],
};

const rad = (d: number) => (d * Math.PI) / 180;

/** Atoms reachable from `start` without passing through `block`. */
function subtree(mol: Molecule, start: number, block: number): Set<number> {
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const n of mol.neighbors(cur)) {
      if (n.id === block || seen.has(n.id)) continue;
      seen.add(n.id);
      stack.push(n.id);
    }
  }
  return seen;
}

/**
 * Tidies coordination centres: ligands are rotated rigidly onto the ideal directions for
 * the coordination number (keeping their cyclic order). Metal-ligand bonds to labelled atoms
 * are drawn 30 % longer so that a visible bond remains between the two labels.
 * Metals in chelate rings or with η bonds are left alone.
 */
export function tidyMetalCentres(mol: Molecule): void {
  for (const metal of mol.atoms.values()) {
    if (!isMetal(metal.el)) continue;
    if ([...mol.haptics.values()].some((h) => h.metal === metal.id)) continue;
    const ligands = mol.neighbors(metal.id);
    const ideal = IDEAL[ligands.length];
    if (!ideal) continue;
    const trees = ligands.map((l) => subtree(mol, l.id, metal.id));
    // Chelates (two ligand atoms in one fragment) keep their layout.
    const all = new Set<number>();
    let chelate = false;
    for (const t of trees) for (const id of t) {
      if (all.has(id)) chelate = true;
      all.add(id);
    }
    if (chelate) continue;
    const current = ligands.map((l) => Math.atan2(l.y - metal.y, l.x - metal.x));
    const order = ligands.map((_, i) => i).sort((p, q) => current[p] - current[q]);
    // Rotate the ideal set (cyclic shift + offset) to minimise total angular movement.
    let best: { shift: number; offset: number; cost: number } = { shift: 0, offset: 0, cost: Infinity };
    const idealRad = ideal.map(rad).sort((p, q) => p - q);
    for (let shift = 0; shift < ligands.length; shift++) {
      for (const offset of ligands.length === 6 ? [0, rad(30)] : [0]) {
        let cost = 0;
        order.forEach((li, k) => {
          let d = idealRad[(k + shift) % ligands.length] + offset - current[li];
          d = Math.atan2(Math.sin(d), Math.cos(d));
          cost += d * d;
        });
        if (cost < best.cost) best = { shift, offset, cost };
      }
    }
    const backup = new Map([...all].map((id) => [id, { x: mol.atom(id).x, y: mol.atom(id).y }]));
    order.forEach((li, k) => {
      const target = idealRad[(k + best.shift) % ligands.length] + best.offset;
      const lig = ligands[li];
      const delta = target - current[li];
      const cos = Math.cos(delta);
      const sin = Math.sin(delta);
      // Rotate the ligand fragment about the metal, then slide it to the target distance.
      for (const id of trees[li]) {
        const a = mol.atom(id);
        const dx = a.x - metal.x;
        const dy = a.y - metal.y;
        a.x = metal.x + dx * cos - dy * sin;
        a.y = metal.y + dx * sin + dy * cos;
      }
      const r = Math.hypot(lig.x - metal.x, lig.y - metal.y) || 1;
      const move = (lig.el === 'C' ? 1.1 : 1.45) - r;
      const ux = (lig.x - metal.x) / r;
      const uy = (lig.y - metal.y) / r;
      for (const id of trees[li]) {
        const a = mol.atom(id);
        a.x += ux * move;
        a.y += uy * move;
      }
    });
    // Undo if ligands now clash (bulky ligands such as PPh3 keep the original layout).
    if (clashes(mol, trees)) for (const [id, p] of backup) Object.assign(mol.atom(id), p);
  }
}

function clashes(mol: Molecule, trees: Set<number>[]): boolean {
  for (let i = 0; i < trees.length; i++) {
    for (let j = i + 1; j < trees.length; j++) {
      for (const p of trees[i]) {
        const a = mol.atom(p);
        for (const q of trees[j]) {
          const b = mol.atom(q);
          if (Math.hypot(a.x - b.x, a.y - b.y) < 0.7) return true;
        }
      }
    }
  }
  return false;
}

/** Connected parts of `ids` (bonds and η bonds between them count as connections). */
export function components(mol: Molecule, ids: Iterable<number>): number[][] {
  const keep = new Set(ids);
  const adj = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    if (!keep.has(a) || !keep.has(b)) return;
    adj.set(a, [...(adj.get(a) ?? []), b]);
    adj.set(b, [...(adj.get(b) ?? []), a]);
  };
  for (const b of mol.bonds.values()) link(b.a, b.b);
  for (const h of mol.haptics.values()) for (const x of h.atoms) link(h.metal, x);
  const seen = new Set<number>();
  const out: number[][] = [];
  for (const start of keep) {
    if (seen.has(start)) continue;
    const comp: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const cur = stack.pop()!;
      comp.push(cur);
      for (const n of adj.get(cur) ?? []) if (!seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
    out.push(comp);
  }
  return out;
}

type Pt = { x: number; y: number };

/**
 * Rigid placement (rotation + translation, no reflection) of `fresh` that best matches
 * `old` (least squares, same order). Keeps a cleaned fragment where and roughly how it was.
 */
export function alignRigid(old: Pt[], fresh: Pt[]): Pt[] {
  const f = rigidTransform(old, fresh);
  return fresh.map(f);
}

/** The rigid motion (rotation + translation) behind alignRigid, to apply to other points. */
export function rigidTransform(old: Pt[], fresh: Pt[]): (p: Pt) => Pt {
  const n = old.length;
  const mean = (ps: Pt[]) => ({ x: ps.reduce((s, p) => s + p.x, 0) / n, y: ps.reduce((s, p) => s + p.y, 0) / n });
  const co = mean(old);
  const cf = mean(fresh);
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const a = { x: fresh[i].x - cf.x, y: fresh[i].y - cf.y };
    const b = { x: old[i].x - co.x, y: old[i].y - co.y };
    sxx += a.x * b.x + a.y * b.y;
    sxy += a.x * b.y - a.y * b.x;
  }
  const t = n > 1 ? Math.atan2(sxy, sxx) : 0;
  const [c, s] = [Math.cos(t), Math.sin(t)];
  return (p: Pt) => {
    const x = p.x - cf.x;
    const y = p.y - cf.y;
    return { x: co.x + x * c - y * s, y: co.y + x * s + y * c };
  };
}

/**
 * Pushes the parts apart until no atom of one part is closer than `gap` (bond lengths) to
 * an atom of another. The largest part stays put; smaller ones move away from it.
 */
export function separateParts(mol: Molecule, parts: number[][], gap = 1.2): void {
  const sorted = [...parts].sort((a, b) => b.length - a.length);
  const placed: number[] = [];
  for (const part of sorted) {
    for (let iter = 0; iter < 50; iter++) {
      let worst: { d: number; a: Pt; b: Pt } | null = null;
      for (const id of part) {
        const a = mol.atom(id);
        for (const other of placed) {
          const b = mol.atom(other);
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < gap && (!worst || d < worst.d)) worst = { d, a, b };
        }
      }
      if (!worst) break;
      // Move the whole part along the line from the clash partner, a bit beyond the gap.
      let dx = worst.a.x - worst.b.x;
      let dy = worst.a.y - worst.b.y;
      const l = Math.hypot(dx, dy);
      if (l < 1e-6) [dx, dy] = [1, 0];
      else [dx, dy] = [dx / l, dy / l];
      const step = gap - worst.d + 0.1;
      for (const id of part) {
        const a = mol.atom(id);
        a.x += dx * step;
        a.y += dy * step;
      }
    }
    placed.push(...part);
  }
}
