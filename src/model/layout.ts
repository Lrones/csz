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
    if (chelate) {
      // The chelate ring keeps its shape; the other ligands still get longer bonds to the metal.
      const shared = new Set<number>();
      const seen = new Set<number>();
      for (const t of trees) for (const id of t) (seen.has(id) ? shared : seen).add(id);
      ligands.forEach((lig, i) => {
        if ([...trees[i]].some((id) => shared.has(id))) return;
        stretchLigand(mol, metal, lig, trees[i]);
      });
      continue;
    }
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
      stretchLigand(mol, metal, lig, trees[li]);
    });
    // Undo if ligands now clash (bulky ligands such as PPh3 keep the original layout).
    if (clashes(mol, trees)) for (const [id, p] of backup) Object.assign(mol.atom(id), p);
  }
}

/** Slides a ligand fragment along its bond so that the metal–ligand bond gets its drawn length (longer to labelled atoms). */
function stretchLigand(mol: Molecule, metal: { x: number; y: number }, lig: { x: number; y: number; el: string }, tree: Set<number>): void {
  const r = Math.hypot(lig.x - metal.x, lig.y - metal.y) || 1;
  const move = (lig.el === 'C' ? 1.1 : 1.45) - r;
  const ux = (lig.x - metal.x) / r;
  const uy = (lig.y - metal.y) / r;
  for (const id of tree) {
    const a = mol.atom(id);
    a.x += ux * move;
    a.y += uy * move;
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
 * Lines the parts of a drawing up from left to right in the given order (e.g. the cation and
 * anion of a salt as written in SMILES), vertically centred, with `gap` bond lengths between
 * their atoms' extents: room for the labels and charges at both ends.
 */
export function lineUpParts(mol: Molecule, parts: number[][], gap = 1.6): void {
  if (parts.length < 2) return;
  const box = (part: number[]) => {
    const xs = part.map((id) => mol.atom(id).x);
    const ys = part.map((id) => mol.atom(id).y);
    return { x1: Math.min(...xs), x2: Math.max(...xs), cy: (Math.min(...ys) + Math.max(...ys)) / 2 };
  };
  const first = box(parts[0]);
  let x = first.x2 + gap;
  for (const part of parts.slice(1)) {
    const b = box(part);
    const dx = x - b.x1;
    const dy = first.cy - b.cy;
    for (const id of part) {
      const a = mol.atom(id);
      a.x += dx;
      a.y += dy;
    }
    x += b.x2 - b.x1 + gap;
  }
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

/** Bond directions are snapped to this grid (hexagon-friendly: horizontal and vertical included). */
const SNAP_STEP = Math.PI / 6;

/**
 * The small rotation (at most `maxDeg`) that brings the bonds among `ids` closest to multiples
 * of 30°, so that nearly vertical or horizontal bonds become exactly so. Dashed and dotted
 * bonds (hydrogen bonds etc.) do not count. Returns the angle in radians (0 if none helps).
 */
export function straightenAngle(mol: Molecule, ids: Iterable<number>, maxDeg = 15): number {
  const set = new Set(ids);
  // Bonds of rings other than six-membered ones cannot all lie on the grid, so they count
  // little; η bonds (metal to ring centre) count double, so a sandwich complex stays upright.
  const inSix = new Set<string>();
  const inOther = new Set<string>();
  const key = (x: number, y: number) => (x < y ? `${x}-${y}` : `${y}-${x}`);
  for (const r of mol.rings()) {
    for (let i = 0; i < r.length; i++) (r.length === 6 ? inSix : inOther).add(key(r[i], r[(i + 1) % r.length]));
  }
  const dirs: { t: number; w: number }[] = [];
  for (const b of mol.bonds.values()) {
    if (!set.has(b.a) || !set.has(b.b) || b.kind === 'dashed' || b.kind === 'dotted') continue;
    const p = mol.atom(b.a);
    const q = mol.atom(b.b);
    const k = key(b.a, b.b);
    dirs.push({ t: Math.atan2(q.y - p.y, q.x - p.x), w: inOther.has(k) && !inSix.has(k) ? 0.2 : 1 });
  }
  for (const h of mol.haptics.values()) {
    if (!set.has(h.metal)) continue;
    const m = mol.atom(h.metal);
    const c = mol.centroid(h.atoms);
    dirs.push({ t: Math.atan2(c.y - m.y, c.x - m.x), w: 2 });
  }
  if (!dirs.length) return 0;
  const k = (2 * Math.PI) / SNAP_STEP; // cos(k·θ) peaks on the grid
  const cost = (d: number) => dirs.reduce((s, { t, w }) => s + w * (1 - Math.cos(k * (t + d))), 0);
  const max = (Math.min(maxDeg, 15) * Math.PI) / 180;
  let best = 0;
  let bestCost = cost(0);
  const step = Math.PI / 720; // 0.25°
  for (let d = -max; d <= max + 1e-12; d += step) {
    const c = cost(d);
    if (c < bestCost - 1e-9) [best, bestCost] = [d, c];
  }
  // Refine around the best sample.
  for (let h = step / 2; h > 1e-6; h /= 2) {
    for (const d of [best - h, best + h]) {
      if (Math.abs(d) > max) continue;
      const c = cost(d);
      if (c < bestCost) [best, bestCost] = [d, c];
    }
  }
  return Math.abs(best) < 1e-6 ? 0 : best;
}

/** Rotates the atoms `ids` rigidly by `angle` (radians) around their centroid. */
export function rotateAtoms(mol: Molecule, ids: Iterable<number>, angle: number): void {
  const atoms = [...ids].map((id) => mol.atom(id));
  if (!atoms.length || !angle) return;
  const cx = atoms.reduce((s, a) => s + a.x, 0) / atoms.length;
  const cy = atoms.reduce((s, a) => s + a.y, 0) / atoms.length;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  for (const a of atoms) {
    const x = a.x - cx;
    const y = a.y - cy;
    a.x = cx + x * c - y * s;
    a.y = cy + x * s + y * c;
  }
}

/**
 * The mass number is written upper left of its symbol (IUPAC). A terminal atom bonded into
 * that corner (the methyl of CH3–35S) is turned to the nearest free direction on the 30° grid,
 * so that the bond does not run through the mass number.
 */
export function clearMassNumbers(mol: Molecule): void {
  // Upper left, including straight left (the bond would pass just under the mass number).
  const blocked = (deg: number) => (deg <= -100 && deg >= -180) || deg >= 165;
  for (const a of mol.atoms.values()) {
    if (!a.isotope) continue;
    for (const n of mol.neighbors(a.id)) {
      if (mol.neighbors(n.id).length !== 1 || mol.hapticsOf(n.id).length) continue;
      const r = Math.hypot(n.x - a.x, n.y - a.y);
      const deg = (Math.atan2(n.y - a.y, n.x - a.x) * 180) / Math.PI;
      if (!blocked(deg)) continue;
      let best: { x: number; y: number; score: number } | null = null;
      for (const k of [1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6]) {
        const d = deg + k * 30;
        const nd = ((d + 540) % 360) - 180;
        if (blocked(nd)) continue;
        const x = a.x + r * Math.cos((nd * Math.PI) / 180);
        const y = a.y + r * Math.sin((nd * Math.PI) / 180);
        let min = Infinity;
        for (const o of mol.atoms.values()) if (o.id !== n.id && o.id !== a.id) min = Math.min(min, Math.hypot(o.x - x, o.y - y));
        const score = Math.min(min, 1) - Math.abs(k) * 0.01;
        if (!best || score > best.score) best = { x, y, score };
      }
      if (best && best.score > 0.75) Object.assign(n, { x: best.x, y: best.y });
    }
  }
}

/**
 * Cumulated double bonds (C=C=C, O=C=N, O=C=O) are linear: a terminal neighbour of such a
 * carbon that is off the line is put back on it, opposite the other neighbour.
 */
export function straightenCumulated(mol: Molecule): void {
  for (const c of mol.atoms.values()) {
    if (c.el !== 'C') continue;
    const doubles = mol.bondsOf(c.id).filter((b) => b.order === 2 && b.kind === 'covalent');
    if (doubles.length !== 2 || mol.bondsOf(c.id).length !== 2) continue;
    const [p, q] = mol.neighbors(c.id);
    const angle = Math.abs(Math.atan2((p.x - c.x) * (q.y - c.y) - (p.y - c.y) * (q.x - c.x), (p.x - c.x) * (q.x - c.x) + (p.y - c.y) * (q.y - c.y)));
    if (angle > (175 * Math.PI) / 180) continue;
    const [move, keep] = mol.neighbors(q.id).length === 1 ? [q, p] : mol.neighbors(p.id).length === 1 ? [p, q] : [null, null];
    if (!move || !keep) continue;
    const r = Math.hypot(move.x - c.x, move.y - c.y);
    const l = Math.hypot(c.x - keep.x, c.y - keep.y) || 1;
    move.x = c.x + ((c.x - keep.x) / l) * r;
    move.y = c.y + ((c.y - keep.y) / l) * r;
  }
}
