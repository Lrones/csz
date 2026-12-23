import type { Atom, Molecule, Point } from './molecule';
import { PLACEHOLDERS, isMetal } from './elements';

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

/**
 * Resolves unwanted overlaps inside one part: branches hanging on a single acyclic single bond
 * (a phenyl on its P, a side chain) are turned about the atom they hang on, or mirrored across
 * the bond, wherever that lowers the overlap of atoms that are not bonded to each other and the
 * number of crossing bonds. Branches holding a `pinned` atom stay put. Small turns are
 * preferred. Returns whether anything moved.
 */
export function resolveOverlaps(mol: Molecule, ids: Iterable<number>, pinned: ReadonlySet<number> = new Set()): boolean {
  const part = [...ids];
  const set = new Set(part);
  if (part.length < 4) return false;
  const bonds = [...mol.bonds.values()].filter((b) => set.has(b.a) && set.has(b.b));
  const near = new Set<string>();
  const key = (x: number, y: number) => (x < y ? `${x}-${y}` : `${y}-${x}`);
  const adj = new Map<number, number[]>(part.map((id) => [id, []]));
  for (const b of bonds) {
    adj.get(b.a)!.push(b.b);
    adj.get(b.b)!.push(b.a);
  }
  for (const id of part) {
    const nb = adj.get(id)!;
    for (const n of nb) {
      near.add(key(id, n));
      for (const m of adj.get(n)!) if (m !== id) near.add(key(id, m));
    }
  }
  const pairs: [number, number][] = [];
  for (let i = 0; i < part.length; i++) for (let j = i + 1; j < part.length; j++) if (!near.has(key(part[i], part[j]))) pairs.push([part[i], part[j]]);
  const MIN = 0.8;
  const cross = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }, s: { x: number; y: number }) => {
    const d = (q.x - p.x) * (s.y - r.y) - (q.y - p.y) * (s.x - r.x);
    if (Math.abs(d) < 1e-12) return false;
    const t = ((r.x - p.x) * (s.y - r.y) - (r.y - p.y) * (s.x - r.x)) / d;
    const u = ((r.x - p.x) * (q.y - p.y) - (r.y - p.y) * (q.x - p.x)) / d;
    return t > 0.01 && t < 0.99 && u > 0.01 && u < 0.99;
  };
  // Atoms are looked up once: the costs below are worked out thousands of times.
  const atomPairs = pairs.map(([i, j]) => ({ a: mol.atom(i), b: mol.atom(j) }));
  const lines = bonds.map((b) => ({ p: mol.atom(b.a), q: mol.atom(b.b) }));
  type Line = (typeof lines)[number];
  const joined = (l: Line, m: Line) => l.p === m.p || l.p === m.q || l.q === m.p || l.q === m.q;
  const pairCost = (a: Point, b: Point) => {
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    return d < MIN ? 10 * (MIN - d) ** 2 : 0;
  };
  /** Cost of the whole part: atoms too close and bonds that cross. */
  const cost = () => {
    let c = 0;
    for (const { a, b } of atomPairs) c += pairCost(a, b);
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const [l, m] = [lines[i], lines[j]];
        if (!joined(l, m) && cross(l.p, l.q, m.p, m.q)) c += 1;
      }
    }
    return c;
  };
  /**
   * The share of the cost that changes when a branch moves as a rigid body: its atoms against
   * the other atoms, and the bonds touching it against the bonds that do not lie inside it.
   */
  const branchCost = (atoms: readonly number[]): (() => number) => {
    const inside = new Set(atoms.map((id) => mol.atom(id)));
    const near = atomPairs.filter(({ a, b }) => inside.has(a) !== inside.has(b));
    const rest = lines.filter((l) => !inside.has(l.p) || !inside.has(l.q));
    const crossings: [Line, Line][] = [];
    for (const l of lines) {
      if (!inside.has(l.p) && !inside.has(l.q)) continue;
      for (const m of rest) if (!joined(l, m)) crossings.push([l, m]);
    }
    return () => {
      let c = 0;
      for (const { a, b } of near) c += pairCost(a, b);
      for (const [l, m] of crossings) if (cross(l.p, l.q, m.p, m.q)) c += 1;
      return c;
    };
  };
  const ringBonds = mol.cycleBondKeys();
  const side = (from: number, block: number) => {
    const seen = new Set([from]);
    const stack = [from];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const n of adj.get(cur)!) {
        if (seen.has(n) || (cur === from && n === block)) continue;
        seen.add(n);
        stack.push(n);
      }
    }
    return seen;
  };
  // Branches: the smaller side of every acyclic single bond, turned about the other atom.
  const branches: { pivot: number; axis: number; atoms: number[]; cost?: () => number }[] = [];
  for (const b of bonds) {
    if (b.order !== 1 || ringBonds.has(key(b.a, b.b))) continue;
    const sb = side(b.b, b.a);
    if (sb.has(b.a)) continue;
    const sa = side(b.a, b.b);
    const [atoms, pivot, axis] = sb.size <= sa.size ? [sb, b.a, b.b] : [sa, b.b, b.a];
    if (atoms.size < 2 || [...atoms].some((id) => pinned.has(id))) continue;
    branches.push({ pivot, axis, atoms: [...atoms] });
  }
  if (!branches.length) return false;
  let current = cost();
  if (current < 1e-9) return false;
  const angles = [15, -15, 30, -30, 45, -45, 60, -60, 90, -90, 120, -120, 180];
  let moved = false;
  for (let iter = 0; iter < 40 && current > 1e-9; iter++) {
    let best: { br: (typeof branches)[number]; pos: Map<number, { x: number; y: number }>; c: number } | null = null;
    for (const br of branches) {
      const p = mol.atom(br.pivot);
      const ax = mol.atom(br.axis);
      const old = new Map(br.atoms.map((id) => [id, { x: mol.atom(id).x, y: mol.atom(id).y }]));
      const moving = (br.cost ??= branchCost(br.atoms));
      const fixed = current - moving();
      const trial = (f: (q: { x: number; y: number }) => { x: number; y: number }, penalty: number) => {
        for (const id of br.atoms) Object.assign(mol.atom(id), f(old.get(id)!));
        const c = fixed + moving() + penalty;
        if (c < current - 1e-6 && (!best || c < best.c)) best = { br, pos: new Map(br.atoms.map((id) => [id, { x: mol.atom(id).x, y: mol.atom(id).y }])), c };
        for (const id of br.atoms) Object.assign(mol.atom(id), old.get(id)!);
      };
      for (const deg of angles) {
        const t = (deg * Math.PI) / 180;
        const [c, s] = [Math.cos(t), Math.sin(t)];
        trial((q) => ({ x: p.x + (q.x - p.x) * c - (q.y - p.y) * s, y: p.y + (q.x - p.x) * s + (q.y - p.y) * c }), 0.001 * Math.abs(deg));
      }
      // Mirror across the bond (pivot -> branch atom); not for branches with wedges or hashes,
      // which would change their configuration.
      const inBranch = new Set(br.atoms);
      if (bonds.some((b) => (b.stereo === 'wedge' || b.stereo === 'hash') && (inBranch.has(b.a) || inBranch.has(b.b)))) continue;
      const ux = ax.x - p.x;
      const uy = ax.y - p.y;
      const ll = ux * ux + uy * uy || 1;
      trial((q) => {
        const t = ((q.x - p.x) * ux + (q.y - p.y) * uy) / ll;
        const fx = p.x + t * ux;
        const fy = p.y + t * uy;
        return { x: 2 * fx - q.x, y: 2 * fy - q.y };
      }, 0.02);
    }
    if (!best) break;
    const chosen = best as { br: (typeof branches)[number]; pos: Map<number, { x: number; y: number }>; c: number };
    for (const [id, q] of chosen.pos) Object.assign(mol.atom(id), q);
    current = cost();
    moved = true;
  }
  return moved;
}

/** Distance (bond lengths) below which atoms that are not bonded or 1,3-neighbours count as crowded. */
export const CROWD_DISTANCE = 1.2;
/** Atoms closer than this (bond lengths) count as clearly crowded and start relieveCrowding. */
export const CROWD_TRIGGER = 0.9;

/**
 * Gives crowded branches room, the way one draws by hand: substituents that come too close
 * (the methyls of two neighbouring thiophenes, an aryl next to a ring) are turned slightly apart
 * about the atom they hang on. Bond angles give way only a little (at most `maxDeg` per branch),
 * every branch near the crowding shares the turn, and nothing far away moves. Branches = the
 * smaller side of an acyclic single bond, or a single terminal atom. Branches holding a `pinned`
 * atom, or bonds with wedges or hashes at the pivot, stay put. Returns whether anything moved.
 *
 * `flips` (automatic layouts: SMILES, Clean): first mirror branches across their bond (another
 * conformation, the ideal bond angles and lengths kept, E/Z unchanged) wherever that helps;
 * angles bend only for what crowding is left (Leon 2026-12-08). Without it (hand drawings) the
 * drawn conformation is kept and only bends a little.
 */
export function relieveCrowding(mol: Molecule, ids: Iterable<number>, pinned: ReadonlySet<number> = new Set(), maxDeg = 30, flips = false): boolean {
  const part = [...ids].filter((id) => mol.atoms.has(id));
  const set = new Set(part);
  if (part.length < 5) return false;
  const adj = new Map<number, number[]>(part.map((id) => [id, []]));
  const bonds = [...mol.bonds.values()].filter((b) => set.has(b.a) && set.has(b.b));
  for (const b of bonds) {
    adj.get(b.a)!.push(b.b);
    adj.get(b.b)!.push(b.a);
  }
  const key = (x: number, y: number) => (x < y ? `${x}-${y}` : `${y}-${x}`);
  const near = new Set<string>();
  for (const id of part) for (const n of adj.get(id)!) {
    near.add(key(id, n));
    for (const m of adj.get(n)!) if (m !== id) near.add(key(id, m));
  }
  const pairs: [number, number][] = [];
  for (let i = 0; i < part.length; i++) for (let j = i + 1; j < part.length; j++) if (!near.has(key(part[i], part[j]))) pairs.push([part[i], part[j]]);
  const D = CROWD_DISTANCE;
  const crowding = (only?: Set<number>) => {
    let c = 0;
    for (const [i, j] of pairs) {
      if (only && !only.has(i) && !only.has(j)) continue;
      const a = mol.atom(i);
      const b = mol.atom(j);
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < D) c += (D - d) ** 2;
    }
    return c;
  };
  // Only clear crowding starts it (atoms closer than CROWD_TRIGGER); the turn then aims at
  // CROWD_DISTANCE. A drawing it has relieved once is left alone the next time.
  const tight = pairs.some(([i, j]) => {
    const a = mol.atom(i);
    const b = mol.atom(j);
    return Math.hypot(a.x - b.x, a.y - b.y) < CROWD_TRIGGER;
  });
  if (!tight) return false;
  const ringBonds = mol.cycleBondKeys();
  const side = (from: number, block: number) => {
    const seen = new Set([from]);
    const stack = [from];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const n of adj.get(cur)!) {
        if (seen.has(n) || (cur === from && n === block)) continue;
        seen.add(n);
        stack.push(n);
      }
    }
    return seen;
  };
  interface Branch { pivot: number; axis: number; atoms: number[]; set: Set<number>; turn: number; weight: number; wedged: boolean }
  const branches: Branch[] = [];
  for (const b of bonds) {
    if (b.order !== 1 || ringBonds.has(key(b.a, b.b)) || b.stereo === 'wedge' || b.stereo === 'hash' || b.kind === 'dative') continue;
    const sb = side(b.b, b.a);
    if (sb.has(b.a)) continue;
    const sa = side(b.a, b.b);
    const [atoms, pivot, axis] = sb.size <= sa.size ? [sb, b.a, b.b] : [sa, b.b, b.a];
    // Half of the molecule never swings round; metal centres keep their template geometry.
    if ([...atoms].some((id) => pinned.has(id)) || atoms.size > part.length * 0.4) continue;
    const metal = (id: number) => isMetal(mol.atom(id).el) || PLACEHOLDERS.has(mol.atom(id).el);
    if (metal(pivot) || [...atoms].some(metal)) continue;
    // The pivot must keep at least one other bond: a branch is turned against the rest.
    if (adj.get(pivot)!.length < 2) continue;
    // A lone terminal atom (a methyl) bends reluctantly; a ring turns as a whole more willingly,
    // the way it is drawn by hand.
    // Mirroring a branch with wedges or hashes would change its configuration.
    const wedged = [...mol.bonds.values()].some((x) => (x.stereo === 'wedge' || x.stereo === 'hash') && (atoms.has(x.a) || atoms.has(x.b)));
    branches.push({ pivot, axis, atoms: [...atoms], set: atoms, turn: 0, weight: atoms.size === 1 ? 3 : 1 + 0.05 * atoms.size, wedged });
  }
  if (!branches.length) return false;
  const W_CROWD = 10;
  const W_TURN = 1;
  const limit = (maxDeg * Math.PI) / 180;
  const rotate = (br: Branch, t: number) => {
    const p = mol.atom(br.pivot);
    const [c, s] = [Math.cos(t), Math.sin(t)];
    for (const id of br.atoms) {
      const q = mol.atom(id);
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      q.x = p.x + dx * c - dy * s;
      q.y = p.y + dx * s + dy * c;
    }
  };
  let moved = false;
  if (flips) {
    const mirror = (br: Branch) => {
      const p = mol.atom(br.pivot);
      const ax = mol.atom(br.axis);
      const ux = ax.x - p.x;
      const uy = ax.y - p.y;
      const ll = ux * ux + uy * uy || 1;
      for (const id of br.atoms) {
        const q = mol.atom(id);
        const t = ((q.x - p.x) * ux + (q.y - p.y) * uy) / ll;
        q.x = 2 * (p.x + t * ux) - q.x;
        q.y = 2 * (p.y + t * uy) - q.y;
      }
    };
    for (let round = 0; round < 10; round++) {
      let best: Branch | null = null;
      let bestGain = 1e-6;
      const all = crowding();
      for (const br of branches) {
        if (br.atoms.length < 2 || br.wedged) continue;
        mirror(br);
        const gain = all - crowding();
        mirror(br);
        if (gain > bestGain) {
          bestGain = gain;
          best = br;
        }
      }
      if (!best) break;
      mirror(best);
      moved = true;
    }
  }
  // Coordinate descent in shrinking steps; every sweep visits all branches, so neighbouring
  // branches share the turn instead of one of them taking it all.
  for (const stepDeg of [8, 4, 2, 1]) {
    const step = (stepDeg * Math.PI) / 180;
    for (let sweep = 0; sweep < 30; sweep++) {
      let improved = false;
      for (const br of branches) {
        const before = W_CROWD * crowding(br.set) + W_TURN * br.weight * br.turn ** 2;
        let best = 0;
        let bestCost = before - 1e-7;
        for (const d of [step, -step]) {
          const t = br.turn + d;
          if (Math.abs(t) > limit) continue;
          rotate(br, d);
          const c = W_CROWD * crowding(br.set) + W_TURN * br.weight * t ** 2;
          rotate(br, -d);
          if (c < bestCost) {
            bestCost = c;
            best = d;
          }
        }
        if (best) {
          rotate(br, best);
          br.turn += best;
          improved = moved = true;
        }
      }
      if (!improved) break;
    }
  }
  return moved;
}

/**
 * Small counterions next to the ion they balance (B14, Leon 2026-12-13): a part of at most four
 * atoms with a net charge goes beside the atom of opposite charge in another part, in the
 * widest free direction of that atom, at a short distance and clear of all other atoms. Parts
 * without such a partner keep their place (lined up).
 */
export function placeCounterions(mol: Molecule, parts: number[][]): void {
  const charge = (part: number[]) => part.reduce((s, id) => s + mol.atom(id).charge, 0);
  const taken = new Set<number>();
  for (const ion of parts) {
    const q = charge(ion);
    if (ion.length > 4 || !q) continue;
    const own = new Set(ion);
    // The partner: an atom of opposite charge in a larger part, not yet given a counterion.
    let partner: Atom | undefined;
    for (const other of parts) {
      if (other === ion || other.length <= ion.length) continue;
      partner = other.map((id) => mol.atom(id)).find((a) => Math.sign(a.charge) === -Math.sign(q) && !taken.has(a.id));
      if (partner) break;
    }
    if (!partner) continue;
    taken.add(partner.id);
    const p = partner;
    const dirs = mol.neighbors(p.id).map((n) => Math.atan2(n.y - p.y, n.x - p.x)).sort((a, b) => a - b);
    let free = -Math.PI / 4;
    if (dirs.length) {
      let best = -1;
      for (let i = 0; i < dirs.length; i++) {
        const a = dirs[i];
        const b = i + 1 < dirs.length ? dirs[i + 1] : dirs[0] + 2 * Math.PI;
        if (b - a > best) [best, free] = [b - a, (a + b) / 2];
      }
    }
    const c = mol.centroid(ion);
    const radius = ion.reduce((m, id) => Math.max(m, Math.hypot(mol.atom(id).x - c.x, mol.atom(id).y - c.y)), 0);
    const others = [...mol.atoms.values()].filter((a) => !own.has(a.id));
    const clear = (x: number, y: number) => others.every((a) => Math.hypot(a.x - x, a.y - y) >= 1.15 + radius);
    // The free direction first, then turned a little to either side, then a little further out.
    let spot: Point | null = null;
    for (const r of [1.7, 2.1, 2.6]) {
      for (const t of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
        const x = p.x + Math.cos(free + t) * (r + radius);
        const y = p.y + Math.sin(free + t) * (r + radius);
        if (clear(x, y)) {
          spot = { x, y };
          break;
        }
      }
      if (spot) break;
    }
    if (!spot) continue;
    for (const id of ion) {
      const a = mol.atom(id);
      a.x += spot.x - c.x;
      a.y += spot.y - c.y;
    }
  }
}
