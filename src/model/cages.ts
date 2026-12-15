import type { Molecule, Point } from './molecule';

/**
 * Cages and bridged bicycles from SMILES, drawn the way the IUPAC recommendations (Blue Book
 * P-23, P-31.1.4) show them, instead of RDKit's flat layout:
 * - adamantane and cubane as perspective templates, hidden edges dashed and behind;
 * - bicyclo[2.2.1] and [2.2.2] (norbornane, quinuclidine...) as a regular six-membered ring with
 *   the bridgeheads at the top and bottom and the bridge drawn inside it.
 * Substituents are put back pointing away from the cage.
 */

interface CageTemplate {
  name: string;
  /** Atom positions (y down) in book pixels; scaled to bond length 1. */
  atoms: [number, number][];
  /** Bonds between template atoms; true = hidden edge (drawn dashed, behind); 'front' = on top where it crosses. */
  bonds: [number, number, (boolean | 'front')?][];
  /** Elements the template expects at some positions (N of morphinan): mappings that put them elsewhere lose. */
  els?: Record<number, string>;
}

const H3 = Math.sqrt(3) / 2;
/** Points in bond lengths, to template pixels (90 per bond length). */
const px = (pts: [number, number][]): [number, number][] => pts.map(([x, y]) => [x * 90, y * 90]);

/** Blue Book P-31.1.4.2.4 / P-23.7 drawings (atom order = locant order 1, 2, ...). */
const TEMPLATES: CageTemplate[] = [
  {
    name: 'adamantane',
    atoms: [
      [165, 68], [250, 97], [258, 183], [205, 237], [125, 215], [50, 237], [90, 170], [90, 90], [125, 135], [180, 200],
    ],
    bonds: [
      [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 0], [0, 8], [8, 4], [6, 9, true], [9, 2, true],
    ],
  },
  {
    name: 'cubane',
    atoms: [
      [152, 128], [152, 228], [45, 205], [135, 155], [240, 180], [240, 75], [138, 52], [45, 97],
    ],
    bonds: [
      [7, 0], [0, 1], [1, 2], [2, 7], [7, 6], [6, 5], [5, 0], [5, 4], [4, 1], [6, 3, true], [3, 2, true], [3, 4, true],
    ],
  },
  {
    // Morphinan (Blue Book P-101.2.6, PDF p. 60): rings A, B, C as a hydrophenanthrene with
    // vertical side bonds, the ethano-amine bridge C15–C16–N17 from C13 to C9 across ring B, in
    // front where it crosses C9–C10 (that bond gets the gap). Index = locant − 1.
    name: 'morphinan',
    atoms: px([
      [H3, -0.5], [0, -1], [-H3, -0.5], [-H3, 0.5], // 1–4
      [-H3, 2.5], [-H3, 3.5], [0, 4], [H3, 3.5], // 5–8
      [2 * H3, 2], [2 * H3, 1], [H3, 0.5], [0, 1], // 9–12 (C11 = 10, C12 = 11)
      [0, 2], [H3, 2.5], // 13, 14
      [1.0, 1.45], [2.63, 1.5], [2.63, 2.5], // 15, 16, N17
    ]),
    bonds: [
      [0, 1], [1, 2], [2, 3], [3, 11], [11, 10], [10, 0], // ring A
      [10, 9], [9, 8], [8, 13], [13, 12], [12, 11], // ring B
      [12, 4], [4, 5], [5, 6], [6, 7], [7, 13], // ring C
      [12, 14], [14, 15, 'front'], [15, 16], [16, 8], // bridge
    ],
    els: { 16: 'N' },
  },
];

const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** Ring bonds of the drawing grouped into ring systems (atoms and bonds). */
function ringSystems(mol: Molecule): { atoms: number[]; bonds: Set<string> }[] {
  const ringBond = new Set<string>();
  for (const r of mol.rings()) for (let i = 0; i < r.length; i++) ringBond.add(key(r[i], r[(i + 1) % r.length]));
  const adj = new Map<number, number[]>();
  for (const k of ringBond) {
    const [a, b] = k.split('-').map(Number);
    adj.set(a, [...(adj.get(a) ?? []), b]);
    adj.set(b, [...(adj.get(b) ?? []), a]);
  }
  const seen = new Set<number>();
  const out: { atoms: number[]; bonds: Set<string> }[] = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const atoms: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const c = stack.pop()!;
      atoms.push(c);
      for (const n of adj.get(c)!) if (!seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
    const set = new Set(atoms);
    out.push({ atoms, bonds: new Set([...ringBond].filter((k) => set.has(Number(k.split('-')[0])))) });
  }
  return out;
}

/** All mappings template index -> atom id that preserve the bond graph exactly. */
function isomorphisms(t: CageTemplate, atoms: number[], bonds: Set<string>): number[][] {
  if (atoms.length !== t.atoms.length || bonds.size !== t.bonds.length) return [];
  const tAdj = t.atoms.map(() => [] as number[]);
  for (const [a, b] of t.bonds) {
    tAdj[a].push(b);
    tAdj[b].push(a);
  }
  const adj = new Map<number, number[]>(atoms.map((id) => [id, []]));
  for (const k of bonds) {
    const [a, b] = k.split('-').map(Number);
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }
  const out: number[][] = [];
  const map: number[] = [];
  const used = new Set<number>();
  const rec = (i: number) => {
    if (i === t.atoms.length) return void out.push([...map]);
    for (const id of atoms) {
      if (used.has(id) || adj.get(id)!.length !== tAdj[i].length) continue;
      if (tAdj[i].some((j) => j < i && !bonds.has(key(map[j], id)))) continue;
      map[i] = id;
      used.add(id);
      rec(i + 1);
      used.delete(id);
    }
  };
  rec(0);
  return out;
}

/** Lays out the cages and bridged bicycles of a molecule fresh from SMILES (see above). */
export function layoutCages(mol: Molecule): void {
  for (const sys of ringSystems(mol)) {
    const placed = templateCage(mol, sys) ?? bridgedBicycle(mol, sys);
    if (placed) placeSubstituents(mol, sys.atoms, placed);
  }
}

/** Substituent count of a ring-system atom (bonds leaving the system). */
function outside(mol: Molecule, id: number, set: Set<number>): number {
  return mol.neighbors(id).filter((n) => !set.has(n.id)).length;
}

function templateCage(mol: Molecule, sys: { atoms: number[]; bonds: Set<string> }): Point | null {
  const set = new Set(sys.atoms);
  for (const t of TEMPLATES) {
    const maps = isomorphisms(t, sys.atoms, sys.bonds);
    if (!maps.length) continue;
    // Substituents and heteroatoms preferably at the front: atoms on hidden edges count against.
    // (weighted by the number of hidden edges at the atom: the vertex at the back counts most).
    const hidden = t.atoms.map(() => 0);
    for (const [a, b, back] of t.bonds) if (back === true) [hidden[a], hidden[b]] = [hidden[a] + 1, hidden[b] + 1];
    const wrongEl = (m: number[]) => Object.entries(t.els ?? {}).filter(([i, el]) => mol.atom(m[Number(i)]).el !== el).length * 1000;
    const score = (m: number[]) => wrongEl(m) + m.reduce((s, id, i) => s + hidden[i] * (outside(mol, id, set) * 2 + (mol.atom(id).el !== 'C' ? 1 : 0)), 0);
    const best = maps.reduce((p, q) => (score(q) < score(p) ? q : p));
    const pts = scaled(t.atoms);
    const old = mol.centroid(sys.atoms);
    best.forEach((id, i) => Object.assign(mol.atom(id), { x: old.x + pts[i].x, y: old.y + pts[i].y }));
    for (const [a, b, back] of t.bonds) {
      const bond = mol.bondBetween(best[a], best[b])!;
      bond.depth = back === 'front' ? 'front' : back ? 'back' : undefined;
    }
    return old;
  }
  return null;
}

/** Template points centred on the origin and scaled to a mean bond length of 1. */
function scaled(pts: [number, number][]): Point[] {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return pts.map(([x, y]) => ({ x: (x - cx) / 90, y: (y - cy) / 90 }));
}

/**
 * Bicyclo[2.2.1] and [2.2.2]: two bridges of two atoms form a regular hexagon standing on a
 * vertex, bridgeheads at the top and bottom; the short bridge runs inside it, right of centre.
 */
function bridgedBicycle(mol: Molecule, sys: { atoms: number[]; bonds: Set<string> }): Point | null {
  const set = new Set(sys.atoms);
  const deg = (id: number) => [...sys.bonds].filter((k) => k.split('-').map(Number).includes(id)).length;
  const heads = sys.atoms.filter((id) => deg(id) === 3);
  if (heads.length !== 2 || sys.atoms.some((id) => deg(id) !== 2 && deg(id) !== 3)) return null;
  // The three bridges between the bridgeheads.
  const bridges: number[][] = [];
  for (const start of mol.neighbors(heads[0]).map((a) => a.id).filter((id) => sys.bonds.has(key(heads[0], id)))) {
    const path: number[] = [];
    let prev = heads[0];
    let cur = start;
    while (cur !== heads[1]) {
      path.push(cur);
      const next = mol.neighbors(cur).map((a) => a.id).find((id) => id !== prev && sys.bonds.has(key(cur, id)));
      if (next === undefined) return null;
      [prev, cur] = [cur, next];
    }
    bridges.push(path);
  }
  bridges.sort((a, b) => b.length - a.length);
  const lens = bridges.map((b) => b.length);
  if (lens[0] !== 2 || lens[1] !== 2 || (lens[2] !== 1 && lens[2] !== 2)) return null;
  // The bridgehead with substituents or a heteroatom goes on top (1-azoniabicyclo[2.2.1]heptane).
  const rank = (id: number) => outside(mol, id, set) * 2 + (mol.atom(id).el !== 'C' ? 1 : 0);
  const [top, bottom] = rank(heads[1]) > rank(heads[0]) ? [heads[1], heads[0]] : heads;
  const fromTop = (path: number[]) => (mol.bondBetween(top, path[0]) ? path : [...path].reverse());
  const old = mol.centroid(sys.atoms);
  const at = (id: number, x: number, y: number) => Object.assign(mol.atom(id), { x: old.x + x, y: old.y + y });
  const h = Math.sqrt(3) / 2;
  at(top, 0, -1);
  at(bottom, 0, 1);
  // Left side: the bridge whose atoms were further left; right side the other one.
  const meanX = (p: number[]) => p.reduce((s, id) => s + mol.atom(id).x, 0) / p.length;
  const [left, right] = meanX(bridges[0]) <= meanX(bridges[1]) ? [bridges[0], bridges[1]] : [bridges[1], bridges[0]];
  const l = fromTop(left);
  const r = fromTop(right);
  at(l[0], -h, -0.5);
  at(l[1], -h, 0.5);
  at(r[0], h, -0.5);
  at(r[1], h, 0.5);
  const inner = fromTop(bridges[2]);
  if (inner.length === 1) at(inner[0], 0.42, 0);
  else {
    at(inner[0], 0.3, -0.3);
    at(inner[1], 0.3, 0.42);
  }
  // A one-atom bridge with substituents (camphor, 7-norbornanol): the usual perspective
  // drawing, bridgeheads left and right, the bridge atom above with its substituents pointing
  // up into free space, the more substituted two-atom bridge in front below, the other one
  // behind it (shorter, foreshortened). Nothing crosses.
  if (inner.length === 1 && outside(mol, inner[0], set) > 0) {
    const subs = (p: number[]) => p.reduce((n, id) => n + outside(mol, id, set), 0);
    const [front, back] = subs(l) >= subs(r) ? [l, r] : [r, l];
    at(top, -1, 0);
    at(bottom, 1, 0);
    at(front[0], -0.5, 0.8);
    at(front[1], 0.5, 0.8);
    at(back[0], -0.42, 0.25);
    at(back[1], 0.42, 0.25);
    at(inner[0], 0, -0.65);
  }
  return old;
}

/**
 * Puts every substituent of the ring system back, rigidly turned so that it points away from
 * the cage centre (spread by ±30° when an atom carries two), one bond long.
 */
function placeSubstituents(mol: Molecule, atoms: number[], centre: Point): void {
  const set = new Set(atoms);
  for (const id of atoms) {
    const a = mol.atom(id);
    const subs = mol.neighbors(id).filter((n) => !set.has(n.id));
    if (!subs.length) continue;
    const base = Math.atan2(a.y - centre.y, a.x - centre.x);
    const spread = subs.length === 1 ? [0] : subs.length === 2 ? [-Math.PI / 6, Math.PI / 6] : subs.map((_, i) => ((i - (subs.length - 1) / 2) * Math.PI) / 4);
    // Keep the substituents' order around the atom as they were.
    const now = subs.map((s) => Math.atan2(s.y - a.y, s.x - a.x) - base).map((t) => Math.atan2(Math.sin(t), Math.cos(t)));
    const order = subs.map((_, i) => i).sort((p, q) => now[p] - now[q]);
    order.forEach((si, k) => {
      const sub = subs[si];
      const tree = subtree(mol, sub.id, set);
      const target = base + spread[k];
      const cur = Math.atan2(sub.y - a.y, sub.x - a.x);
      const d = target - cur;
      const [c, s] = [Math.cos(d), Math.sin(d)];
      // Turn about the substituent's own atom after moving it to its new place.
      const nx = a.x + Math.cos(target);
      const ny = a.y + Math.sin(target);
      const ox = sub.x;
      const oy = sub.y;
      for (const tid of tree) {
        const t = mol.atom(tid);
        const dx = t.x - ox;
        const dy = t.y - oy;
        t.x = nx + dx * c - dy * s;
        t.y = ny + dx * s + dy * c;
      }
    });
  }
}

/** Atoms reachable from `start` without entering `stop` (bonds and η bonds). */
function subtree(mol: Molecule, start: number, stop: Set<number>): number[] {
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const n of mol.neighbors(cur)) {
      if (stop.has(n.id) || seen.has(n.id)) continue;
      seen.add(n.id);
      stack.push(n.id);
    }
  }
  return [...seen];
}
