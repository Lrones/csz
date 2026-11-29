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
