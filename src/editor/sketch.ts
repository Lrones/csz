import { isMetal } from '../model/elements';
import { dist, distToSegment, type Atom, type Bond, type BondOrder, type Molecule, type Point } from '../model/molecule';

/** Bond type chosen in the toolbar; applies to straight single-bond strokes. */
export type BondTool = 'single' | 'double' | 'triple' | 'wedge' | 'hash' | 'wavy' | 'bold' | 'dative' | 'dashed' | 'dotted';

export const SNAP_ATOM = 0.35;
/** Scale of the pointer's reach (snapping stroke ends and corners onto atoms): below 1 when zoomed in. */
let snapScale = 1;
export function setSnapScale(f: number): void {
  snapScale = f;
}
const CLICK_LENGTH = 0.3;

/** Ramer–Douglas–Peucker polyline simplification. */
export function simplify(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return [...points];
  let maxD = 0;
  let index = 0;
  const a = points[0];
  const b = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSegment(points[i], a, b);
    if (d > maxD) {
      maxD = d;
      index = i;
    }
  }
  if (maxD <= epsilon) return [a, b];
  const left = simplify(points.slice(0, index + 1), epsilon);
  const right = simplify(points.slice(index), epsilon);
  return [...left.slice(0, -1), ...right];
}

function pathLength(points: Point[]): number {
  let l = 0;
  for (let i = 1; i < points.length; i++) l += dist(points[i - 1], points[i]);
  return l;
}

/** Corners of a stroke: simplified polyline with tiny segments merged away. */
export function corners(points: Point[]): Point[] {
  const size = pathLength(points);
  const eps = Math.min(0.28, Math.max(0.12, size * 0.04));
  const s = simplify(points, eps);
  const out: Point[] = [s[0]];
  for (let i = 1; i < s.length; i++) {
    const last = out[out.length - 1];
    if (dist(last, s[i]) < 0.3 && i < s.length - 1) continue;
    if (dist(last, s[i]) < 0.3 && out.length > 1) out[out.length - 1] = s[i];
    else out.push(s[i]);
  }
  // Drop corners where the direction hardly changes (hand jitter on a straight edge).
  for (let i = 1; i < out.length - 1; ) {
    const a = Math.atan2(out[i].y - out[i - 1].y, out[i].x - out[i - 1].x);
    const b = Math.atan2(out[i + 1].y - out[i].y, out[i + 1].x - out[i].x);
    let turn = Math.abs(b - a);
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    if (turn < (22 * Math.PI) / 180) out.splice(i, 1);
    else i++;
  }
  return out;
}

export function nearestAtom(mol: Molecule, p: Point, radius = SNAP_ATOM, exclude?: Set<number>): Atom | undefined {
  let best: Atom | undefined;
  let bestD = radius;
  for (const a of mol.atoms.values()) {
    if (exclude?.has(a.id)) continue;
    const d = dist(a, p);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  return best;
}

export function nearestBond(mol: Molecule, p: Point, radius = 0.2): Bond | undefined {
  let best: Bond | undefined;
  let bestD = radius;
  for (const b of mol.bonds.values()) {
    const d = distToSegment(p, mol.atom(b.a), mol.atom(b.b));
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/**
 * Drawing geometry from the style: bond angle of chains (default 120°) and the angle grid for
 * drawn bonds (default 15°). Set with setDrawingGeometry.
 */
const geo = { chain: (2 * Math.PI) / 3, grid: Math.PI / 12 };
const turn = () => Math.PI - geo.chain; // direction change between chain bonds (60° at 120°)
const zigHalf = () => turn() / 2; // zigzag bonds lean this far off the chain axis (30° at 120°)

export function setDrawingGeometry(chainAngleDeg: number, snapAngleDeg: number): void {
  geo.chain = (Math.min(180, Math.max(90, chainAngleDeg)) * Math.PI) / 180;
  geo.grid = (Math.min(90, Math.max(1, snapAngleDeg)) * Math.PI) / 180;
}

/** Snaps an angle (radians) to the angle grid. */
export function snapAngle(angle: number): number {
  return Math.round(angle / geo.grid) * geo.grid;
}

/**
 * Wedge or hash on a dative bond, or dative on a wedge/hash: a wedge-shaped dative bond
 * (donor -> acceptor, narrow at the acceptor, in front of or behind the plane). A wedge's
 * narrow end (atom a) becomes the acceptor. Returns false when the tools don't combine.
 */
export function combineDativeWedge(bond: Bond, tool: BondTool): boolean {
  if (bond.order !== 1) return false;
  if ((tool === 'wedge' || tool === 'hash') && bond.kind === 'dative') {
    bond.stereo = tool;
    return true;
  }
  if (tool === 'dative' && bond.kind === 'covalent' && (bond.stereo === 'wedge' || bond.stereo === 'hash')) {
    bond.kind = 'dative';
    [bond.a, bond.b] = [bond.b, bond.a];
    return true;
  }
  return false;
}

export function applyBondTool(bond: Bond, tool: BondTool): void {
  if (tool === 'bold' && bond.kind === 'covalent' && bond.order > 1) {
    // A double or triple bond turns bold and keeps its order (Leon 2026-12-15).
    bond.stereo = 'bold';
    return;
  }
  bond.kind = tool === 'dative' || tool === 'dashed' || tool === 'dotted' ? tool : 'covalent';
  bond.stereo = tool === 'wedge' || tool === 'hash' || tool === 'wavy' || tool === 'bold' ? tool : 'none';
  bond.order = (tool === 'double' ? 2 : tool === 'triple' ? 3 : 1) as BondOrder;
  bond.position = undefined;
}

/** Double-bond tool on a double bond: one side -> centred -> other side -> ... */
export function cycleDoubleBondPosition(bond: Bond, current: number): void {
  const next: Record<number, -1 | 0 | 1> = { 1: 0, 0: -1, [-1]: 1 };
  bond.position = next[current];
}

/** The double or triple bond whose middle is near `p` (not one bonded to `metal`). */
function piBondAt(mol: Molecule, p: Point, metal: number): Bond | undefined {
  let best: Bond | undefined;
  let bestD = 0.35;
  for (const b of mol.bonds.values()) {
    if (b.order < 2 || b.a === metal || b.b === metal) continue;
    const a = mol.atom(b.a);
    const c = mol.atom(b.b);
    const d = dist({ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, p);
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

function ringContaining(mol: Molecule, p: Point): number[] | undefined {
  let best: number[] | undefined;
  let bestD = Infinity;
  for (const r of mol.rings()) {
    const c = mol.centroid(r);
    const inradius = Math.min(...r.map((id) => dist(mol.atom(id), c))) * Math.cos(Math.PI / r.length);
    const d = dist(c, p);
    if (d < inradius * 0.75 && d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

/** Alternating double bonds around a ring ("draw a circle inside a ring" = aromatic). */
function kekulizeRing(mol: Molecule, ring: number[]): void {
  const n = ring.length;
  const bonds = ring.map((id, i) => mol.bondBetween(id, ring[(i + 1) % n])!);
  const busy = (id: number, except: Bond) =>
    mol.bondsOf(id).some((b) => b !== except && b.kind === 'covalent' && b.order > 1 && !bonds.includes(b));
  // Try both phases and keep the one that creates more double bonds without overloading atoms.
  let bestPhase = 0;
  let bestCount = -1;
  for (const phase of [0, 1]) {
    let count = 0;
    for (let i = phase; i < n - (n % 2 && phase === 0 ? 1 : 0); i += 2) {
      const b = bonds[i];
      if (!busy(b.a, b) && !busy(b.b, b)) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      bestPhase = phase;
    }
  }
  for (const b of bonds) b.order = 1;
  const used = new Set<number>();
  for (let k = 0; k < n; k++) {
    const i = (k + bestPhase) % n;
    const b = bonds[i];
    if (k % 2 === 0 && !used.has(b.a) && !used.has(b.b) && !busy(b.a, b) && !busy(b.b, b)) {
      b.order = 2;
      used.add(b.a);
      used.add(b.b);
    }
  }
}

function atomAt(mol: Molecule, p: Point, radius = SNAP_ATOM): Atom {
  return nearestAtom(mol, p, radius) ?? mol.addAtom('C', p.x, p.y);
}

/** Adds a regular ring. `edge` = existing bonded atom pair to fuse onto; `vertex` = existing atom to spiro/attach. */
export function addRing(mol: Molecule, n: number, opts: { center?: Point; edge?: [Atom, Atom]; vertex?: Atom; towards?: Point; rotate?: number }): Atom[] {
  const step = (2 * Math.PI) / n;
  const R = 1 / (2 * Math.sin(Math.PI / n));
  let pts: Point[];
  if (opts.edge) {
    const [p, q] = opts.edge;
    const L = dist(p, q);
    const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    let nx = -(q.y - p.y) / L;
    let ny = (q.x - p.x) / L;
    const t = opts.towards ?? { x: m.x + nx, y: m.y + ny };
    // Away from atoms already on the other side if no direction is given.
    if ((t.x - m.x) * nx + (t.y - m.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    const apothem = (L / 2) / Math.tan(Math.PI / n);
    const c = { x: m.x + nx * apothem, y: m.y + ny * apothem };
    const r = (L / 2) / Math.sin(Math.PI / n);
    const a0 = Math.atan2(p.y - c.y, p.x - c.x);
    const a1 = Math.atan2(q.y - c.y, q.x - c.x);
    const dir = Math.sign(Math.sin(a1 - a0)) || 1;
    pts = Array.from({ length: n }, (_, k) => ({ x: c.x + r * Math.cos(a0 + dir * k * step), y: c.y + r * Math.sin(a0 + dir * k * step) }));
  } else if (opts.vertex) {
    const v = opts.vertex;
    let ang: number;
    if (opts.towards && dist(opts.towards, v) > 0.05) ang = Math.atan2(opts.towards.y - v.y, opts.towards.x - v.x);
    else {
      // Away from existing neighbours.
      const nb = mol.neighbors(v.id);
      const vx = nb.reduce((s, a) => s + (v.x - a.x), 0);
      const vy = nb.reduce((s, a) => s + (v.y - a.y), 0);
      ang = nb.length ? Math.atan2(vy, vx) : -Math.PI / 2;
    }
    const c = { x: v.x + R * Math.cos(ang), y: v.y + R * Math.sin(ang) };
    const a0 = ang + Math.PI;
    pts = Array.from({ length: n }, (_, k) => ({ x: c.x + R * Math.cos(a0 + k * step), y: c.y + R * Math.sin(a0 + k * step) }));
  } else {
    const c = opts.center ?? { x: 0, y: 0 };
    // Standard orientation: a vertex at the top (benzene with vertical side bonds); `rotate` turns it.
    const a0 = -Math.PI / 2 + (opts.rotate ?? 0);
    pts = Array.from({ length: n }, (_, k) => ({ x: c.x + R * Math.cos(a0 + k * step), y: c.y + R * Math.sin(a0 + k * step) }));
  }
  const atoms = pts.map((p, k) => {
    if (k === 0 && opts.edge) return opts.edge[0];
    if (k === 1 && opts.edge) return opts.edge[1];
    if (k === 0 && opts.vertex) return opts.vertex;
    return atomAt(mol, p, 0.3);
  });
  for (let k = 0; k < n; k++) mol.addBond(atoms[k].id, atoms[(k + 1) % n].id);
  return atoms;
}

export interface StrokeResult {
  kind: 'click' | 'bond' | 'order' | 'chain' | 'ring' | 'aromatic' | 'haptic';
  /** Atoms created or touched, for hover/focus after the stroke. */
  atoms: number[];
}

/**
 * Turns a freehand stroke (model coordinates) into structure:
 * - straight line: one bond (30° snapping, standard length), joining existing atoms
 * - stroke over an existing bond: raises its order (single -> double -> triple)
 * - zigzag: a chain, one bond per segment
 * - closed shape: a regular ring with as many atoms as corners (fused onto existing bonds)
 * - closed shape inside a ring: alternating double bonds (aromatic ring)
 * - line from a metal into a ring: η^n bond to all ring atoms
 */
export function applyStroke(mol: Molecule, raw: Point[], tool: BondTool = 'single', frozen?: FrozenChain): StrokeResult {
  if (raw.length === 0 || pathLength(raw) < CLICK_LENGTH) return { kind: 'click', atoms: [] };
  const start = raw[0];
  const end = raw[raw.length - 1];
  const c = corners(raw);
  const total = pathLength(raw);
  const closed = c.length >= 4 && dist(start, end) < Math.max(0.45, total * 0.12);
  // A chain already laid down while drawing stays as it is, also when the stroke closes on
  // itself: the ring is then closed with one bond (no new regular ring that drops atoms).
  if (frozen && frozen.pts.length >= 2) {
    const existing = new Set(mol.atoms.keys());
    // Closing on the chain (its start, or an earlier vertex): the last run of the stroke only
    // closes the ring and adds no atoms; the ring is then made regular.
    // The stroke also closes when it comes back onto itself (a loop at the end of a chain).
    let back = 0;
    let selfClosed = false;
    for (let i = raw.length - 2; i >= 0 && !selfClosed; i--) {
      back += dist(raw[i], raw[i + 1]);
      if (back > 2.5 && dist(raw[i], end) < 0.5) selfClosed = true;
    }
    const closesOn = closed || selfClosed || frozen.pts.slice(0, -2).some((q) => dist(q, end) < 0.7);
    let body = raw;
    if (closesOn && c.length >= 3) {
      const lc = c[c.length - 2];
      let idx = raw.length - 1;
      for (let i = raw.length - 1; i >= 0; i--) if (raw[i] === lc || (raw[i].x === lc.x && raw[i].y === lc.y)) {
        idx = i;
        break;
      }
      body = raw.slice(0, idx + 1);
    }
    return continueFrozen(mol, body, frozen, closesOn ? { end, existing } : undefined);
  }

  if (closed) {
    const pts = c.slice(0, -1);
    const centroid = {
      x: raw.reduce((s, p) => s + p.x, 0) / raw.length,
      y: raw.reduce((s, p) => s + p.y, 0) / raw.length,
    };
    const inside = ringContaining(mol, centroid);
    if (inside) {
      const meanR = raw.reduce((s, p) => s + dist(p, centroid), 0) / raw.length;
      const ringR = Math.min(...inside.map((id) => dist(mol.atom(id), mol.centroid(inside))));
      if (meanR < ringR * 0.95) {
        kekulizeRing(mol, inside);
        return { kind: 'aromatic', atoms: inside };
      }
    }
    const n = Math.max(3, Math.min(8, pts.length));
    // Fuse onto an existing bond if two consecutive corners land on bonded atoms.
    const snapped = pts.map((p) => nearestAtom(mol, p, 0.45 * snapScale));
    for (let i = 0; i < snapped.length; i++) {
      const p = snapped[i];
      const q = snapped[(i + 1) % snapped.length];
      if (p && q && p !== q && mol.bondBetween(p.id, q.id)) {
        const atoms = addRing(mol, n, { edge: [p, q], towards: centroid });
        return { kind: 'ring', atoms: atoms.map((a) => a.id) };
      }
    }
    const vertex = snapped.find((a) => a);
    const atoms = vertex ? addRing(mol, n, { vertex, towards: centroid }) : addRing(mol, n, { center: centroid });
    return { kind: 'ring', atoms: atoms.map((a) => a.id) };
  }

  const startAtom = nearestAtom(mol, start, SNAP_ATOM * snapScale);
  const endAtom = nearestAtom(mol, end, 0.4 * snapScale, startAtom ? new Set([startAtom.id]) : undefined);

  if (c.length === 2) {
    // Haptic: metal <-> inside of a ring.
    const metal = startAtom && isMetal(startAtom.el) ? startAtom : endAtom && isMetal(endAtom.el) ? endAtom : undefined;
    const other = metal === startAtom ? end : start;
    if (metal && !(metal === startAtom ? endAtom : startAtom)) {
      const ring = ringContaining(mol, other);
      if (ring && !ring.includes(metal.id)) {
        mol.addHaptic(metal.id, ring);
        return { kind: 'haptic', atoms: [metal.id, ...ring] };
      }
      // η2: metal <-> middle of a double or triple bond (alkene, alkyne complexes).
      const pi = piBondAt(mol, other, metal.id);
      if (!ring && pi) {
        mol.addHaptic(metal.id, [pi.a, pi.b]);
        return { kind: 'haptic', atoms: [metal.id, pi.a, pi.b] };
      }
    }
    // Over-stroke of an existing bond raises its order.
    if (!startAtom || !endAtom) {
      for (const b of mol.bonds.values()) {
        const pa = mol.atom(b.a);
        const pb = mol.atom(b.b);
        const along = (dist(start, pa) < 0.45 && dist(end, pb) < 0.45) || (dist(start, pb) < 0.45 && dist(end, pa) < 0.45);
        if (along) {
          b.order = (b.order % 3 + 1) as BondOrder;
          b.position = undefined;
          b.stereo = 'none';
          return { kind: 'order', atoms: [b.a, b.b] };
        }
      }
    }
    if (startAtom && endAtom) {
      const existing = mol.bondBetween(startAtom.id, endAtom.id);
      if (existing) {
        existing.order = (existing.order % 3 + 1) as BondOrder;
        existing.position = undefined;
        return { kind: 'order', atoms: [startAtom.id, endAtom.id] };
      }
      const b = mol.addBond(startAtom.id, endAtom.id);
      applyBondTool(b, tool);
      return { kind: 'bond', atoms: [startAtom.id, endAtom.id] };
    }
  }

  // A stroke that passes over atoms of the drawing (not only at its ends) is bonded to them.
  if (!endAtom && strokeHit(mol, raw, new Set(startAtom ? [startAtom.id] : []))) return trackStroke(mol, raw, startAtom);

  // Straight stroke not ending on an atom: its length decides what it becomes.
  if (c.length === 2 && !endAtom) {
    const length = dist(start, end);
    const raw = Math.atan2(end.y - start.y, end.x - start.x);
    const first = startAtom ?? mol.addAtom('C', start.x, start.y);
    const touched = [first.id];
    const addTo = (from: Atom, ang: number): Atom => {
      const p = { x: from.x + Math.cos(ang), y: from.y + Math.sin(ang) };
      const next = nearestAtom(mol, p, 0.3, new Set([from.id])) ?? mol.addAtom('C', p.x, p.y);
      mol.addBond(from.id, next.id);
      touched.push(next.id);
      return next;
    };
    if (length < 1.5) {
      // About one bond: follow the drawn direction, snapping only gently.
      const next = addTo(first, looseDirection(mol, first, raw));
      applyBondTool(mol.bondBetween(first.id, next.id)!, tool);
      return { kind: 'bond', atoms: touched };
    }
    if (length < 2.5) {
      // About two bonds: a straight line (180°).
      const ang = looseDirection(mol, first, raw);
      addTo(addTo(first, ang), ang);
      return { kind: 'chain', atoms: touched };
    }
    // Three bonds or more: zigzag carbon chain as long as the stroke.
    const n = Math.round(length / zigzagAdvance());
    const axis = snapAngle(raw);
    const zig = zigHalf();
    let side = Math.sin(axis - zig) <= Math.sin(axis + zig) ? -1 : 1; // first bond leans upwards
    const nb = mol.neighbors(first.id);
    if (nb.length === 1) {
      // Continue an existing chain trans: first bond as close to 120° from the existing bond.
      const back = Math.atan2(nb[0].y - first.y, nb[0].x - first.x);
      const dev = (sgn: number) => Math.abs(Math.abs(norm(axis + sgn * zig - back)) - geo.chain);
      side = dev(-1) <= dev(1) ? -1 : 1;
    }
    let cur = first;
    for (let k = 0; k < n; k++) cur = addTo(cur, axis + side * (k % 2 === 0 ? 1 : -1) * zig);
    return { kind: 'chain', atoms: touched };
  }

  // Long curved stroke (e.g. straight, then bending): a zigzag chain that follows the whole
  // path, so a long straight part keeps its length and the bend is built from 120° angles.
  if (!endAtom && pathLength(simplify(raw, 0.08)) >= 2.5) return trackStroke(mol, raw, startAtom);

  // Sketched chain (corners) or a stroke ending on an atom: one bond per segment, standard length:
  // - the first bond follows the drawn direction (snapping gently, see looseDirection),
  // - every following bond turns by ±60° (120° bond angle); only an almost straight
  //   stroke stays linear (180°, e.g. alkynes),
  // - a free-standing start snaps to the 30° grid.
  let prev = startAtom ?? mol.addAtom('C', start.x, start.y);
  const touched = [prev.id];
  let prevDir: number | null = null;
  for (let i = 1; i < c.length; i++) {
    const isLast = i === c.length - 1;
    const raw = Math.atan2(c[i].y - c[i - 1].y, c[i].x - c[i - 1].x);
    const ang = prevDir === null ? looseDirection(mol, prev, raw) : standardTurn(prevDir, raw);
    const p = { x: prev.x + Math.cos(ang), y: prev.y + Math.sin(ang) };
    let next: Atom;
    if (isLast && endAtom) next = endAtom;
    else next = nearestAtom(mol, p, 0.35, new Set([prev.id])) ?? mol.addAtom('C', p.x, p.y);
    if (next.id !== prev.id) {
      const b = mol.addBond(prev.id, next.id);
      if (c.length === 2) applyBondTool(b, tool);
    }
    touched.push(next.id);
    prevDir = Math.atan2(next.y - prev.y, next.x - prev.x);
    prev = next;
  }
  return { kind: c.length === 2 ? 'bond' : 'chain', atoms: touched };
}

/**
 * The part of a chain that is already drawn while the stroke goes on: its vertices keep their
 * places, so the chain does not shift while the pen moves (only the last two vertices follow
 * the stroke). A later vertex can be an earlier one again (ring closure: only a bond is added).
 */
export interface FrozenChain {
  /** Vertex positions (model units), in stroke order. */
  pts: Point[];
  /** Per vertex: an atom of the drawing (atom id), an earlier vertex (self index), or a new atom. */
  refs: ({ atom: number } | { self: number } | null)[];
  /** Index of the stroke point where the stroke passes the last vertex (the rest starts there). */
  index: number;
}

/** Builds the frozen part of a chain, then turns the rest of the stroke into structure from its last vertex. */
function continueFrozen(mol: Molecule, raw: Point[], frozen: FrozenChain, close?: { end: Point; existing: Set<number> }): StrokeResult {
  const atoms: Atom[] = [];
  for (const [i, p] of frozen.pts.entries()) {
    const r = frozen.refs[i];
    const a = r && 'atom' in r && mol.atoms.has(r.atom) ? mol.atom(r.atom) : r && 'self' in r && atoms[r.self] ? atoms[r.self] : mol.addAtom('C', p.x, p.y);
    if (i > 0 && a.id !== atoms[i - 1].id && !mol.bondBetween(a.id, atoms[i - 1].id)) mol.addBond(atoms[i - 1].id, a.id);
    atoms.push(a);
  }
  const last = atoms[atoms.length - 1];
  // The rest of the stroke from where it passed the last vertex (the vertex itself lies beside the
  // stroke, on the zigzag: starting there would add that offset to the length every time).
  const rest = raw.slice(frozen.index);
  const ids = atoms.map((a) => a.id);
  if (pathLength(rest) < CLICK_LENGTH) {
    if (close) closeOnChain(mol, ids, close.end, close.existing, true);
    return { kind: 'chain', atoms: ids };
  }
  // The rest continues the zigzag from the last vertex (120° on, a vertex it meets closes a ring).
  const dir = (a: Atom, b: Atom) => Math.atan2(b.y - a.y, b.x - a.x);
  const k = atoms.length;
  const prevDir = dir(atoms[k - 2], last);
  const lastTurn = k >= 3 ? Math.sign(norm(prevDir - dir(atoms[k - 3], atoms[k - 2]))) : 0;
  // Atoms laid down by this stroke are not snapped onto (coming back to them closes a ring).
  const own = new Set(ids.filter((_, i) => !(frozen.refs[i] && 'atom' in frozen.refs[i]!)));
  const res = trackStroke(mol, rest, last, { prevDir, lastTurn }, own);
  const chain = res.atoms[0] === last.id ? [...ids, ...res.atoms.slice(1)] : ids;
  if (close) closeOnChain(mol, chain, close.end, close.existing, true);
  else closeOnChain(mol, chain, raw[raw.length - 1]);
  return { kind: 'chain', atoms: chain };
}

/**
 * A stroke that ends on an earlier vertex of its own chain closes a ring there. The vertex keeps
 * its place: the chain's last atom is bonded to it, or, when the last atom lies (almost) on it,
 * replaced by it. Changes the chain array in place.
 */
function closeOnChain(mol: Molecule, chain: number[], end: Point, existing?: Set<number>, regular = false): void {
  if (chain.length < (regular ? 3 : 4)) return;
  const lastId = chain[chain.length - 1];
  const L = mol.atom(lastId);
  let target: Atom | undefined;
  let best = regular ? 1.5 : 0.5;
  for (const id of chain.slice(0, -2)) {
    const a = mol.atom(id);
    const d = dist(a, end);
    if (d < best && id !== lastId) {
      best = d;
      target = a;
    }
  }
  if (!target) return;
  if (regular) {
    // The ring runs from the vertex closed on to the last atom; all of them stay, they are only
    // moved onto a regular polygon (3 atoms: an equilateral triangle).
    const k = chain.indexOf(target.id);
    const ring = chain.slice(k);
    if (ring.length >= 3 && !mol.bondBetween(lastId, target.id)) mol.addBond(lastId, target.id);
    if (ring.length >= 3) makeRegular(mol, ring, existing ?? new Set());
    chain.push(target.id);
    return;
  }
  if (dist(L, target) < 0.5) {
    // The last atom is the vertex: hand its bonds over and drop it.
    const prev = chain[chain.length - 2];
    mol.removeAtom(lastId);
    if (prev !== target.id && !mol.bondBetween(prev, target.id)) mol.addBond(prev, target.id);
    chain[chain.length - 1] = target.id;
  } else if (dist(L, target) < 1.45 && !mol.bondBetween(lastId, target.id)) {
    mol.addBond(lastId, target.id);
    chain.push(target.id);
  }
}

/**
 * Moves the atoms of a ring (in order, ring[0] = the vertex it was closed on, which stays)
 * onto a regular polygon of bond length 1, on the side where the drawn ring lies and in the
 * drawn direction. Nothing moves if another ring atom was there before the stroke.
 */
function makeRegular(mol: Molecule, ring: number[], existing: Set<number>): void {
  if (ring.slice(1).some((id) => existing.has(id))) return;
  const pts = ring.map((id) => mol.atom(id));
  const n = ring.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  const turn = area >= 0 ? 1 : -1;
  const v0 = pts[0];
  const cen = { x: pts.reduce((t, q) => t + q.x, 0) / n, y: pts.reduce((t, q) => t + q.y, 0) / n };
  let u = { x: cen.x - v0.x, y: cen.y - v0.y };
  const lu = Math.hypot(u.x, u.y) || 1;
  u = { x: u.x / lu, y: u.y / lu };
  const R = 1 / (2 * Math.sin(Math.PI / n));
  const c = { x: v0.x + u.x * R, y: v0.y + u.y * R };
  const t0 = Math.atan2(v0.y - c.y, v0.x - c.x);
  for (let k = 1; k < n; k++) {
    const t = t0 + (turn * 2 * Math.PI * k) / n;
    const a = mol.atom(ring[k]);
    [a.x, a.y] = [c.x + R * Math.cos(t), c.y + R * Math.sin(t)];
  }
}

/**
 * Freezes all but the last two vertices of a chain the stroke has made so far (`res` applied to
 * `mol`, a copy of `base`). Returns the new frozen part, or the old one if it does not grow.
 */
export function freezeChain(base: Molecule, mol: Molecule, res: StrokeResult, stroke: Point[], old?: FrozenChain): FrozenChain | undefined {
  if (res.kind !== 'chain') return old;
  const keep = res.atoms.length - 2;
  if (keep < 2 || keep <= (old?.pts.length ?? 0)) return old;
  const ids = res.atoms.slice(0, keep);
  const pts = ids.map((id) => ({ x: mol.atom(id).x, y: mol.atom(id).y }));
  const refs = ids.map((id, i) => (base.atoms.has(id) ? { atom: id } : ids.indexOf(id) < i ? { self: ids.indexOf(id) } : null));
  // Where the stroke passes the last frozen vertex: the closest stroke point after the old one.
  const v = pts[pts.length - 1];
  let index = old?.index ?? 0;
  let best = Infinity;
  for (let i = old?.index ?? 0; i < stroke.length - 1; i++) {
    const d = dist(stroke[i], v);
    if (d < best) {
      best = d;
      index = i;
    } else if (best < 0.6 && d > best + 1) break; // passed it (a loop may come back later)
  }
  return { pts, refs, index };
}

const zigzagAdvance = () => Math.cos(zigHalf());

/** Corner-to-corner pieces of a stroke with their advance per bond (zigzag run or drawn bond). */
function segmentWeights(stroke: Point[]): { len: number; adv: number; total: number }[] {
  const c = corners(stroke);
  const lens = c.slice(1).map((p, i) => dist(c[i], p));
  const sum = lens.reduce((a, b) => a + b, 0) || 1;
  return lens.map((len) => ({ len, adv: len >= 1.6 ? zigzagAdvance() : 1, total: sum }));
}

/** Point at arc length `s` along a polyline. */
function pointAt(points: Point[], s: number): Point {
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const l = dist(points[i - 1], points[i]);
    if (acc + l >= s && l > 0) {
      const t = (s - acc) / l;
      return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t };
    }
    acc += l;
  }
  return points[points.length - 1];
}

/**
 * Zigzag chain that tracks a freehand path: one bond per bond length of path, every bond at
 * 120° to the previous one, each step choosing the ±60° turn whose new atom stays closest to
 * the corresponding point on the stroke. Straight parts become regular zigzags, bends follow.
 */
export function trackStroke(mol: Molecule, stroke: Point[], startAtom?: Atom, cont?: { prevDir: number; lastTurn: number }, skip?: Set<number>): StrokeResult {
  const hit = strokeHit(mol, stroke, new Set([...(skip ?? []), ...(startAtom ? [startAtom.id] : [])]));
  if (!hit) return trackPlain(mol, stroke, startAtom, cont);
  // The stroke runs over an atom of the drawing: the chain is bonded to it there, and the rest
  // of the stroke goes on from that atom.
  const target = hit.atom;
  const part = [...stroke.slice(0, hit.index + 1), { x: target.x, y: target.y }];
  const before = new Set(mol.atoms.keys());
  let chain: number[];
  if (pathLength(simplify(part, 0.08)) < 1.4) {
    const first = startAtom ?? mol.addAtom('C', stroke[0].x, stroke[0].y);
    if (!mol.bondBetween(first.id, target.id)) mol.addBond(first.id, target.id);
    chain = [first.id, target.id];
  } else {
    chain = trackPlain(mol, part, startAtom, cont).atoms;
    const lastId = chain[chain.length - 1];
    if (lastId !== target.id) {
      const last = mol.atom(lastId);
      const prev = chain[chain.length - 2];
      if (!before.has(lastId) && prev !== undefined && dist(last, target) < 0.75) {
        // The chain's last atom lies on the atom: the chain ends in that atom instead.
        mol.removeAtom(lastId);
        if (prev !== target.id && !mol.bondBetween(prev, target.id)) mol.addBond(prev, target.id);
        chain[chain.length - 1] = target.id;
      } else {
        if (!mol.bondBetween(lastId, target.id)) mol.addBond(lastId, target.id);
        chain.push(target.id);
      }
    }
  }
  const rest = stroke.slice(hit.index + 1);
  if (pathLength(rest) < 0.6) return { kind: 'chain', atoms: chain };
  const more = trackStroke(mol, [{ x: target.x, y: target.y }, ...rest], target, undefined, new Set([...(skip ?? []), ...chain]));
  return { kind: 'chain', atoms: [...chain, ...more.atoms.slice(1)] };
}

/** Distance the pen must cover before an atom it passes over counts (it starts on or beside its own atom). */
const HIT_START = 0.6;
/** How close the stroke must pass an atom to snap onto it. */
const HIT_RADIUS = 0.28;

/** The first atom of the drawing the stroke passes over (after leaving its start), with the stroke index there. */
export function strokeHit(mol: Molecule, stroke: Point[], exclude: Set<number>): { atom: Atom; index: number } | null {
  const atoms = [...mol.atoms.values()].filter((a) => !exclude.has(a.id));
  if (!atoms.length) return null;
  let arc = 0;
  for (let i = 1; i < stroke.length; i++) {
    arc += dist(stroke[i - 1], stroke[i]);
    if (arc < HIT_START) continue;
    let best: Atom | null = null;
    let bd = HIT_RADIUS * snapScale;
    for (const a of atoms) {
      const d = dist(a, stroke[i]);
      if (d < bd) [bd, best] = [d, a];
    }
    if (!best) continue;
    // The closest point of this pass, not the first one inside the radius.
    let j = i;
    while (j + 1 < stroke.length && dist(best, stroke[j + 1]) <= dist(best, stroke[j])) j++;
    return { atom: best, index: j };
  }
  return null;
}

function trackPlain(mol: Molecule, stroke: Point[], startAtom?: Atom, cont?: { prevDir: number; lastTurn: number }): StrokeResult {
  // Light simplification removes hand jitter, which would otherwise inflate the path length.
  const raw = simplify(stroke, 0.08);
  const total = pathLength(raw);
  // How many bonds the stroke stands for: a long straight run becomes a zigzag, which advances
  // only cos 30° per bond; shorter pieces between corners are bonds drawn one by one.
  const segs = segmentWeights(stroke);
  const effTotal = segs.reduce((acc, g) => acc + g.len / g.adv, 0);
  const n = cont ? Math.round(effTotal) : Math.max(1, Math.round(effTotal));
  /** Arc length on the stroke where bond k should end. */
  const arcFor = (k: number): number => {
    let e = (Math.min(k, n) * effTotal) / n;
    let arc = 0;
    for (const g of segs) {
      const w = g.len / g.adv;
      if (e <= w) return ((arc + e * g.adv) / g.total) * total;
      e -= w;
      arc += g.len;
    }
    return total;
  };
  let prev = startAtom ?? mol.addAtom('C', raw[0].x, raw[0].y);
  const touched = [prev.id];
  // Continuing a chain: keep turning ±60° from its last bond, alternating.
  let prevDir: number | null = cont?.prevDir ?? null;
  let lastTurn = cont?.lastTurn ?? 0;
  for (let k = 1; k <= n; k++) {
    const target = pointAt(raw, arcFor(k));
    // Look one step further ahead for the first bond so that the zigzag starts on the right side.
    const ahead = pointAt(raw, arcFor(k + 1));
    let cands: number[];
    if (prevDir === null) {
      const grid = snapAngle;
      const d1 = Math.atan2(target.y - prev.y, target.x - prev.x);
      const d2 = Math.atan2(ahead.y - prev.y, ahead.x - prev.x);
      if (mol.neighbors(prev.id).length) cands = standardDirections(mol, prev);
      // A drawn zigzag: its first bond is drawn already. A straight start: zigzag ±30° around it.
      else if (Math.abs(norm(d1 - d2)) > Math.PI / 12) cands = [grid(d1)];
      else cands = [grid(d2) - zigHalf(), grid(d2) + zigHalf()];
    } else cands = [prevDir + turn(), prevDir - turn()];
    let best = cands[0];
    let bestScore = Infinity;
    for (const a of cands) {
      const p = { x: prev.x + Math.cos(a), y: prev.y + Math.sin(a) };
      let score = dist(p, target);
      if (prevDir === null) score += 0.5 * dist(p, ahead) - 0.02 * Math.sin(-a); // tie: lean upwards
      else if (Math.sign(norm(a - prevDir)) === lastTurn) score += 0.05; // tie: keep alternating
      if (score < bestScore) {
        bestScore = score;
        best = a;
      }
    }
    if (prevDir !== null) lastTurn = Math.sign(norm(best - prevDir));
    const p = { x: prev.x + Math.cos(best), y: prev.y + Math.sin(best) };
    const next = nearestAtom(mol, p, 0.3, new Set([prev.id])) ?? mol.addAtom('C', p.x, p.y);
    if (next.id !== prev.id) mol.addBond(prev.id, next.id);
    touched.push(next.id);
    prevDir = Math.atan2(next.y - prev.y, next.x - prev.x);
    prev = next;
  }
  return { kind: 'chain', atoms: touched };
}

const norm = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Direction for a single drawn bond: the standard direction (120° to existing bonds, or a gap
 * bisector) when the stroke is within 20° of it, otherwise the drawn direction on a 15° grid.
 */
export function looseDirection(mol: Molecule, atom: Atom, raw: number): number {
  const grid = snapAngle(raw);
  if (mol.neighbors(atom.id).length === 0) return grid;
  const std = standardDirections(mol, atom);
  let best = grid;
  let bestD = (20 * Math.PI) / 180;
  for (const a of std) {
    const d = Math.abs(norm(a - raw));
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  return best;
}

/** Standard directions for a new bond: 120° and 180° to a single neighbour, gap bisectors otherwise. */
function standardDirections(mol: Molecule, atom: Atom): number[] {
  const nb = mol.neighbors(atom.id);
  const angles = nb.map((n) => Math.atan2(n.y - atom.y, n.x - atom.x)).sort((p, q) => p - q);
  if (nb.length === 1) return [angles[0] + geo.chain, angles[0] - geo.chain, angles[0] + Math.PI];
  const out: number[] = [];
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i];
    const b = i + 1 < angles.length ? angles[i + 1] : angles[0] + 2 * Math.PI;
    if (b - a > Math.PI / 3 + 1e-6) out.push(a + (b - a) / 2);
  }
  return out;
}

/** Next chain direction: previous direction turned by ±60°, or straight on for a nearly straight stroke. */
export function standardTurn(prevDir: number, raw: number): number {
  const turn = norm(raw - prevDir);
  if (Math.abs(turn) < (15 * Math.PI) / 180) return prevDir;
  return prevDir + Math.sign(turn) * (Math.PI - geo.chain);
}


/** Best free direction (radians) for a new bond on an atom: 120° zigzag or widest gap. */
export function freeDirection(mol: Molecule, atom: Atom): number {
  const nb = mol.neighbors(atom.id);
  if (nb.length === 0) return -Math.PI / 6;
  const angles = nb.map((n) => Math.atan2(n.y - atom.y, n.x - atom.x)).sort((p, q) => p - q);
  if (nb.length === 1) {
    const a = angles[0];
    // Continue a zigzag: choose the side that is trans to the neighbour's other bond.
    const n = nb[0];
    const nn = mol.neighbors(n.id).filter((x) => x.id !== atom.id);
    const cands = [a + geo.chain, a - geo.chain];
    if (nn.length) {
      const far = (ang: number) => {
        const p = { x: atom.x + Math.cos(ang), y: atom.y + Math.sin(ang) };
        return Math.min(...nn.map((x) => dist(x, p)));
      };
      return far(cands[0]) >= far(cands[1]) ? cands[0] : cands[1];
    }
    // Prefer the candidate that points more to the right/up for a pleasant default.
    return Math.cos(cands[0]) >= Math.cos(cands[1]) ? cands[0] : cands[1];
  }
  let best = 0;
  let bestGap = -1;
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i];
    const b = i + 1 < angles.length ? angles[i + 1] : angles[0] + 2 * Math.PI;
    if (b - a > bestGap) {
      bestGap = b - a;
      best = a + (b - a) / 2;
    }
  }
  return best;
}
