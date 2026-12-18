import { UFF_PARAMS } from './uff-params';

/**
 * A small UFF force field (Rappé et al., J. Am. Chem. Soc. 1992, 114, 10024) for the pre-optimisation
 * of structures MMFF94 has no parameters for: metal complexes, boron, heavier main-group elements.
 * It is a starting geometry for a quantum-chemical optimisation, not a result of its own.
 *
 * Terms: UFF bond stretch (with bond-order and electronegativity corrections), UFF angle bend,
 * UFF torsions, planarity of sp2 centres (as improper torsions, a simplification of the UFF
 * inversion term) and UFF van der Waals (Lennard-Jones 12-6). Angles at metals do not use UFF:
 * every metal gets the ideal polyhedron (octahedron, square plane...) that best fits the drawing,
 * so cis/trans and fac/mer come out as drawn. η^n ligands are held on the ring axis of the metal.
 */

export interface FFAtom {
  el: string;
  /** UFF atom type, e.g. C_3, N_R, Fe6+2. */
  type: string;
  metal: boolean;
}

export interface FFBond {
  a: number;
  b: number;
  /** 1, 1.5 (aromatic), 2, 3. */
  order: number;
}

/** η^n attachment: metal index, ring atom indices. */
export interface FFHaptic {
  metal: number;
  atoms: number[];
}

/** Angle restraint at a metal between two ligand sites (an atom or the centroid of an η ligand). */
interface SiteAngle {
  metal: number;
  s1: number[];
  s2: number[];
  cos0: number;
}

type Vec = [number, number, number];

const DEG = Math.PI / 180;

function params(type: string): readonly number[] {
  return UFF_PARAMS[type] ?? UFF_PARAMS['C_3'];
}

/** Natural bond length r_ij of UFF (Å). */
export function uffBondLength(t1: string, t2: string, order: number): number {
  const [ri, , , , , , , , xi] = params(t1);
  const [rj, , , , , , , , xj] = params(t2);
  const rbo = order > 1 ? -0.1332 * (ri + rj) * Math.log(order) : 0;
  const ren = (ri * rj * (Math.sqrt(xi) - Math.sqrt(xj)) ** 2) / (xi * ri + xj * rj);
  return ri + rj + rbo - ren;
}

/** UFF types of an element: the first listed type of the element (metals) or by hybridisation. */
export function metalType(el: string): string {
  const key = Object.keys(UFF_PARAMS).find((k) => k === el || k.startsWith(el.length === 1 ? `${el}_` : el));
  return key ?? 'C_3';
}

const hyb = (type: string): number => {
  const c = type[2];
  if (c === '1') return 1;
  if (c === '2' || c === 'R') return 2;
  if (c === '3') return 3;
  return 0;
};

/** A term with numerical gradient (few atoms, rare: metal sites, η rings). */
interface Term {
  atoms: number[];
  e: (x: Float64Array) => number;
}

/** Angle term with analytic gradient: f(cos θ) → [E, dE/dcos θ]. */
interface AngleTerm {
  i: number;
  j: number;
  k: number;
  f: (c: number) => [number, number];
}

/** Torsion term with analytic gradient: f(φ) → [E, dE/dφ]. */
interface TorsionTerm {
  i: number;
  j: number;
  k: number;
  l: number;
  f: (phi: number) => [number, number];
}

/** Ideal polyhedra (unit vectors). */
export const POLYHEDRA: Record<string, Vec[]> = {
  linear: [
    [1, 0, 0],
    [-1, 0, 0],
  ],
  'trigonal planar': [0, 120, 240].map((d) => [Math.cos(d * DEG), Math.sin(d * DEG), 0] as Vec),
  tetrahedral: [
    [1, 1, 1],
    [1, -1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
  ].map((v) => v.map((c) => c / Math.sqrt(3)) as Vec),
  'square planar': [
    [1, 0, 0],
    [0, 1, 0],
    [-1, 0, 0],
    [0, -1, 0],
  ],
  'trigonal bipyramidal': [[0, 0, 1], [0, 0, -1], ...[0, 120, 240].map((d) => [Math.cos(d * DEG), Math.sin(d * DEG), 0] as Vec)],
  'square pyramidal': [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
    [-1, 0, 0],
    [0, -1, 0],
  ],
  octahedral: [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ],
  'pentagonal bipyramidal': [[0, 0, 1], [0, 0, -1], ...[0, 72, 144, 216, 288].map((d) => [Math.cos(d * DEG), Math.sin(d * DEG), 0] as Vec)],
};

/** Polyhedra to try for a coordination number. */
const SHAPES: Record<number, string[]> = {
  2: ['linear'],
  3: ['trigonal planar'],
  4: ['tetrahedral', 'square planar'],
  5: ['trigonal bipyramidal', 'square pyramidal'],
  6: ['octahedral'],
  7: ['pentagonal bipyramidal'],
};

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec): Vec => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

function permutations(n: number): number[][] {
  if (n === 1) return [[0]];
  const out: number[][] = [];
  for (const p of permutations(n - 1)) for (let i = 0; i <= p.length; i++) out.push([...p.slice(0, i), n - 1, ...p.slice(i)]);
  return out;
}

/**
 * Best assignment of ligand directions to the vertices of a polyhedron, judged by the angles
 * between ligand pairs (independent of orientation). Returns the mismatch (mean squared cosine
 * difference) and the target cosine for every pair.
 */
export function fitPolyhedron(dirs: Vec[], shape: string): { score: number; cos: number[][] } {
  const verts = POLYHEDRA[shape];
  const n = dirs.length;
  let best = Infinity;
  let bestPerm: number[] = [];
  for (const p of permutations(n)) {
    let s = 0;
    for (let i = 0; i < n && s < best; i++) for (let j = i + 1; j < n; j++) s += (dot(dirs[i], dirs[j]) - dot(verts[p[i]], verts[p[j]])) ** 2;
    if (s < best) {
      best = s;
      bestPerm = p;
    }
  }
  const cos = dirs.map((_, i) => dirs.map((__, j) => dot(verts[bestPerm[i]], verts[bestPerm[j]])));
  return { score: best / ((n * (n - 1)) / 2), cos };
}

/** Square planar is the usual geometry of these four-coordinate d8 metals. */
const SQUARE_PLANAR_METALS = new Set(['Pt', 'Pd', 'Au', 'Rh', 'Ir']);

export interface CentreGeometry {
  metal: number;
  shape: string;
}

export interface MinimiseResult {
  energy: number;
  iterations: number;
  converged: boolean;
}

export class UFF {
  readonly terms: Term[] = [];
  readonly angles: AngleTerm[] = [];
  readonly torsions: TorsionTerm[] = [];
  /** van der Waals pairs: i, j, D, x. */
  private vdw: [number, number, number, number][] = [];
  /** Bonds with analytic gradient: i, j, k, r0. */
  private stretch: [number, number, number, number][] = [];
  readonly centres: CentreGeometry[] = [];

  constructor(
    readonly atoms: FFAtom[],
    readonly bonds: FFBond[],
    readonly haptics: FFHaptic[],
    /** Start coordinates (x0 y0 z0 x1...), used to pick the polyhedron at each metal. */
    start: Float64Array,
    /** Atoms whose start geometry carries depth information (wedges, 3D rotation). */
    hasDepth: (metal: number) => boolean,
  ) {
    const n = atoms.length;
    const nb: Set<number>[] = atoms.map(() => new Set());
    for (const b of bonds) {
      nb[b.a].add(b.b);
      nb[b.b].add(b.a);
    }
    const order = (a: number, b: number) => bonds.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))?.order ?? 1;

    // Bond stretch.
    for (const b of bonds) {
      const t1 = atoms[b.a].type;
      const t2 = atoms[b.b].type;
      const r0 = uffBondLength(t1, t2, b.order);
      const k = (664.12 * params(t1)[5] * params(t2)[5]) / r0 ** 3;
      this.stretch.push([b.a, b.b, k, r0]);
    }

    // η ligands: the metal on the ring axis, at the usual metal–centroid distance.
    const hapticPartner = atoms.map(() => new Set<number>());
    for (const h of haptics) {
      const ringR = h.atoms.length >= 3 ? 1.4 / (2 * Math.sin(Math.PI / h.atoms.length)) : 0.67;
      const dc = params(atoms[h.metal].type)[0] + (h.atoms.length >= 5 ? 0.33 : 0.6);
      const r0 = Math.hypot(dc, ringR);
      for (const a of h.atoms) {
        this.stretch.push([h.metal, a, 200, r0]);
        hapticPartner[h.metal].add(a);
        hapticPartner[a].add(h.metal);
      }
      // All ring atoms at the same distance keeps the metal on the axis; a flat ring keeps the axis normal.
      if (h.atoms.length >= 4) {
        const ring = h.atoms;
        for (let i = 0; i < ring.length; i++) {
          const q = [ring[i], ring[(i + 1) % ring.length], ring[(i + 2) % ring.length], ring[(i + 3) % ring.length]];
          this.torsions.push({ i: q[0], j: q[1], k: q[2], l: q[3], f: (phi) => [5 * (1 - Math.cos(2 * phi)), 10 * Math.sin(2 * phi)] });
        }
      }
    }

    // Angle bend (not at metals).
    for (let j = 0; j < n; j++) {
      if (atoms[j].metal) continue;
      const list = [...nb[j]];
      const pj = params(atoms[j].type);
      const theta0 = pj[1] * DEG;
      for (let x = 0; x < list.length; x++)
        for (let y = x + 1; y < list.length; y++) {
          const i = list[x];
          const k = list[y];
          const rij = uffBondLength(atoms[i].type, atoms[j].type, order(i, j));
          const rjk = uffBondLength(atoms[j].type, atoms[k].type, order(j, k));
          const c0 = Math.cos(theta0);
          const rik = Math.sqrt(rij * rij + rjk * rjk - 2 * rij * rjk * c0);
          const ka = ((2 * 664.12 * params(atoms[i].type)[5] * params(atoms[k].type)[5]) / rik ** 5) * (3 * rij * rjk * (1 - c0 * c0) - rik * rik * c0);
          const h = hyb(atoms[j].type);
          if (pj[1] >= 179 || h === 1) this.angles.push({ i, j, k, f: (c) => [ka * (1 + c), ka] });
          else if (Math.abs(pj[1] - 120) < 1 && h === 2) {
            // ka/9 (1 − cos 3θ) = ka/9 (1 − 4c³ + 3c)
            this.angles.push({ i, j, k, f: (c) => [(ka / 9) * (1 - 4 * c * c * c + 3 * c), (ka / 9) * (-12 * c * c + 3)] });
          } else {
            const s0 = Math.sin(theta0);
            const C2 = 1 / (4 * s0 * s0);
            const C1 = -4 * C2 * c0;
            const C0 = C2 * (2 * c0 * c0 + 1);
            this.angles.push({ i, j, k, f: (c) => [ka * (C0 + C1 * c + C2 * (2 * c * c - 1)), ka * (C1 + 4 * C2 * c)] });
          }
        }
    }

    // Torsions about bonds between non-metal atoms.
    for (const b of bonds) {
      const [j, k] = [b.a, b.b];
      if (atoms[j].metal || atoms[k].metal) continue;
      const hj = hyb(atoms[j].type);
      const hk = hyb(atoms[k].type);
      if (hj === 1 || hk === 1 || !hj || !hk) continue;
      const ni = [...nb[j]].filter((x) => x !== k);
      const nl = [...nb[k]].filter((x) => x !== j);
      if (!ni.length || !nl.length) continue;
      let V: number;
      let nPer: number;
      let cosNPhi0: number;
      if (hj === 3 && hk === 3) {
        V = Math.sqrt(params(atoms[j].type)[6] * params(atoms[k].type)[6]) || 0.1;
        nPer = 3;
        cosNPhi0 = -1;
      } else if (hj === 2 && hk === 2) {
        V = 5 * Math.sqrt((params(atoms[j].type)[7] || 1.25) * (params(atoms[k].type)[7] || 1.25)) * (1 + 4.18 * Math.log(b.order));
        nPer = 2;
        cosNPhi0 = -1;
      } else {
        V = 1;
        nPer = 6;
        cosNPhi0 = 1;
      }
      V /= ni.length * nl.length;
      for (const i of ni)
        for (const l of nl) {
          if (i === l) continue;
          this.torsions.push({ i, j, k, l, f: (phi) => [0.5 * V * (1 - cosNPhi0 * Math.cos(nPer * phi)), 0.5 * V * cosNPhi0 * nPer * Math.sin(nPer * phi)] });
        }
    }

    // Planar sp2 centres with three neighbours.
    for (let c = 0; c < n; c++) {
      const h = hyb(atoms[c].type);
      if (h !== 2 || nb[c].size !== 3 || !/^[CNO]_/.test(atoms[c].type)) continue;
      const [a, b2, d] = [...nb[c]];
      const toO2 = [a, b2, d].some((x) => atoms[x].type === 'O_2');
      const K = (atoms[c].el === 'C' && toO2 ? 50 : 6) * 2;
      for (const [p, q, r] of [
        [a, b2, d],
        [b2, d, a],
        [d, a, b2],
      ]) {
        this.torsions.push({ i: p, j: c, k: q, l: r, f: (phi) => [(K / 6) * (1 - Math.cos(2 * phi)), (K / 3) * Math.sin(2 * phi)] });
      }
    }

    // Metal centres: angles from the best-fitting ideal polyhedron.
    for (let m = 0; m < n; m++) {
      if (!atoms[m].metal) continue;
      const sites: number[][] = [...nb[m]].map((a) => [a]);
      for (const h of haptics) if (h.metal === m) sites.push(h.atoms);
      const shapes = SHAPES[sites.length];
      if (!shapes) continue;
      const centre: Vec = [start[3 * m], start[3 * m + 1], start[3 * m + 2]];
      const dirs = sites.map((s) => norm(sub(centroidOf(start, s), centre)));
      let shape = shapes[0];
      let cos: number[][] = [];
      if (shapes.length === 1) cos = fitPolyhedron(dirs, shape).cos;
      else {
        const fits = shapes.map((s) => ({ s, ...fitPolyhedron(dirs, s) }));
        // A flat drawing says nothing about tetrahedral or square planar (four ligands) or about
        // trigonal bipyramidal or square pyramidal (five): then the metal or the usual shape
        // decides. With wedges, the other shape has to fit clearly better to be taken.
        const usual = sites.length === 5 ? 'trigonal bipyramidal' : SQUARE_PLANAR_METALS.has(atoms[m].el) ? 'square planar' : 'tetrahedral';
        const weight = (f: { s: string; score: number }) => (f.s === usual ? 0.5 : 1) * f.score;
        fits.sort((p, q) => weight(p) - weight(q));
        const f = hasDepth(m) ? fits[0] : fits.find((x) => x.s === usual)!;
        shape = f.s;
        cos = f.cos;
      }
      this.centres.push({ metal: m, shape });
      const restraints: SiteAngle[] = [];
      for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) restraints.push({ metal: m, s1: sites[i], s2: sites[j], cos0: cos[i][j] });
      for (const r of restraints) {
        const ids = [r.metal, ...r.s1, ...r.s2];
        this.terms.push({
          atoms: ids,
          e: (x) => {
            const c: Vec = [x[3 * r.metal], x[3 * r.metal + 1], x[3 * r.metal + 2]];
            const u = norm(sub(centroidOf(x, r.s1), c));
            const v = norm(sub(centroidOf(x, r.s2), c));
            return 60 * (dot(u, v) - r.cos0) ** 2;
          },
        });
      }
    }

    // van der Waals for atoms more than two bonds apart (η partners count as bonded).
    const near = atoms.map(() => new Set<number>());
    for (let i = 0; i < n; i++) {
      const first = new Set([...nb[i], ...hapticPartner[i]]);
      for (const j of first) {
        near[i].add(j);
        for (const k of nb[j]) near[i].add(k);
        for (const k of hapticPartner[j]) near[i].add(k);
      }
    }
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        if (near[i].has(j)) continue;
        const pi = params(atoms[i].type);
        const pj = params(atoms[j].type);
        this.vdw.push([i, j, Math.sqrt(pi[3] * pj[3]), Math.sqrt(pi[2] * pj[2])]);
      }
  }

  /** Energy (kcal/mol) and gradient. */
  evaluate(x: Float64Array, grad: Float64Array): number {
    grad.fill(0);
    let e = 0;
    for (const [i, j, k, r0] of this.stretch) {
      const dx = x[3 * i] - x[3 * j];
      const dy = x[3 * i + 1] - x[3 * j + 1];
      const dz = x[3 * i + 2] - x[3 * j + 2];
      const r = Math.hypot(dx, dy, dz) || 1e-9;
      const d = r - r0;
      e += 0.5 * k * d * d;
      const f = (k * d) / r;
      grad[3 * i] += f * dx;
      grad[3 * i + 1] += f * dy;
      grad[3 * i + 2] += f * dz;
      grad[3 * j] -= f * dx;
      grad[3 * j + 1] -= f * dy;
      grad[3 * j + 2] -= f * dz;
    }
    for (const [i, j, D, x0] of this.vdw) {
      const dx = x[3 * i] - x[3 * j];
      const dy = x[3 * i + 1] - x[3 * j + 1];
      const dz = x[3 * i + 2] - x[3 * j + 2];
      const r2 = Math.max(dx * dx + dy * dy + dz * dz, 0.01);
      const s6 = (x0 * x0) / r2;
      const t6 = s6 * s6 * s6;
      e += D * (t6 * t6 - 2 * t6);
      // dE/dr / r
      const f = (D * (-12 * t6 * t6 + 12 * t6)) / r2;
      grad[3 * i] += f * dx;
      grad[3 * i + 1] += f * dy;
      grad[3 * i + 2] += f * dz;
      grad[3 * j] -= f * dx;
      grad[3 * j + 1] -= f * dy;
      grad[3 * j + 2] -= f * dz;
    }
    for (const t of this.angles) e += angleTerm(x, grad, t);
    for (const t of this.torsions) e += torsionTerm(x, grad, t);
    // The other terms touch a few atoms each: central differences on those coordinates.
    const h = 1e-5;
    for (const t of this.terms) {
      e += t.e(x);
      for (const a of new Set(t.atoms))
        for (let c = 0; c < 3; c++) {
          const idx = 3 * a + c;
          const keep = x[idx];
          x[idx] = keep + h;
          const ep = t.e(x);
          x[idx] = keep - h;
          const em = t.e(x);
          x[idx] = keep;
          grad[idx] += (ep - em) / (2 * h);
        }
    }
    return e;
  }

  energy(x: Float64Array): number {
    return this.evaluate(x, new Float64Array(x.length));
  }

  /** L-BFGS minimisation in place. Atoms in `fixed` keep their coordinates. */
  minimise(x: Float64Array, maxIterations = 2000, gradTol = 0.05, fixed?: Iterable<number>): MinimiseResult {
    const n = x.length;
    const held = fixed ? [...fixed] : [];
    const evaluate = (p: Float64Array, grad: Float64Array) => {
      const en = this.evaluate(p, grad);
      for (const i of held) grad[3 * i] = grad[3 * i + 1] = grad[3 * i + 2] = 0;
      return en;
    };
    const m = 8;
    const S: Float64Array[] = [];
    const Y: Float64Array[] = [];
    const rho: number[] = [];
    let g = new Float64Array(n);
    let e = evaluate(x, g);
    let it = 0;
    for (; it < maxIterations; it++) {
      let gmax = 0;
      for (let i = 0; i < n; i++) gmax = Math.max(gmax, Math.abs(g[i]));
      if (gmax < gradTol) return { energy: e, iterations: it, converged: true };
      // Two-loop recursion.
      const q = Float64Array.from(g);
      const alpha: number[] = [];
      for (let k = S.length - 1; k >= 0; k--) {
        const a = rho[k] * dotN(S[k], q);
        alpha[k] = a;
        for (let i = 0; i < n; i++) q[i] -= a * Y[k][i];
      }
      if (S.length) {
        const k = S.length - 1;
        const gamma = dotN(S[k], Y[k]) / dotN(Y[k], Y[k]);
        for (let i = 0; i < n; i++) q[i] *= gamma;
      } else {
        const s = 0.1 / Math.max(gmax, 1e-9);
        for (let i = 0; i < n; i++) q[i] *= s;
      }
      for (let k = 0; k < S.length; k++) {
        const b = rho[k] * dotN(Y[k], q);
        for (let i = 0; i < n; i++) q[i] += S[k][i] * (alpha[k] - b);
      }
      // q is now H·g; the step is −q. Fall back to steepest descent if it is not downhill.
      let slope = -dotN(q, g);
      if (slope >= 0) {
        S.length = Y.length = rho.length = 0;
        const s = 0.1 / Math.max(gmax, 1e-9);
        for (let i = 0; i < n; i++) q[i] = g[i] * s;
        slope = -dotN(q, g);
      }
      // Limit the largest atom displacement to 0.3 Å.
      let qmax = 0;
      for (let i = 0; i < n; i++) qmax = Math.max(qmax, Math.abs(q[i]));
      let step = qmax > 0.3 ? 0.3 / qmax : 1;
      const xNew = new Float64Array(n);
      const gNew = new Float64Array(n);
      let eNew = Infinity;
      for (let tries = 0; tries < 30; tries++) {
        for (let i = 0; i < n; i++) xNew[i] = x[i] - step * q[i];
        eNew = evaluate(xNew, gNew);
        if (eNew <= e + 1e-4 * step * slope) break;
        step *= 0.5;
      }
      if (!(eNew < e + 1e-9)) {
        if (!S.length) return { energy: e, iterations: it, converged: false };
        S.length = Y.length = rho.length = 0;
        continue;
      }
      const s = new Float64Array(n);
      const y = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        s[i] = xNew[i] - x[i];
        y[i] = gNew[i] - g[i];
      }
      const sy = dotN(s, y);
      if (sy > 1e-10) {
        S.push(s);
        Y.push(y);
        rho.push(1 / sy);
        if (S.length > m) {
          S.shift();
          Y.shift();
          rho.shift();
        }
      }
      x.set(xNew);
      g = gNew;
      const de = e - eNew;
      e = eNew;
      if (de < 1e-7 && gmax < gradTol * 20) return { energy: e, iterations: it + 1, converged: true };
    }
    return { energy: e, iterations: it, converged: false };
  }
}

/** Adds the gradient of an angle term, returns its energy. */
function angleTerm(x: Float64Array, g: Float64Array, t: AngleTerm): number {
  const { i, j, k } = t;
  const ax = x[3 * i] - x[3 * j];
  const ay = x[3 * i + 1] - x[3 * j + 1];
  const az = x[3 * i + 2] - x[3 * j + 2];
  const bx = x[3 * k] - x[3 * j];
  const by = x[3 * k + 1] - x[3 * j + 1];
  const bz = x[3 * k + 2] - x[3 * j + 2];
  const la = Math.hypot(ax, ay, az) || 1e-9;
  const lb = Math.hypot(bx, by, bz) || 1e-9;
  const c = clamp((ax * bx + ay * by + az * bz) / (la * lb));
  const [e, de] = t.f(c);
  const p = 1 / (la * lb);
  const gi = [de * (bx * p - (c * ax) / (la * la)), de * (by * p - (c * ay) / (la * la)), de * (bz * p - (c * az) / (la * la))];
  const gk = [de * (ax * p - (c * bx) / (lb * lb)), de * (ay * p - (c * by) / (lb * lb)), de * (az * p - (c * bz) / (lb * lb))];
  for (let d = 0; d < 3; d++) {
    g[3 * i + d] += gi[d];
    g[3 * k + d] += gk[d];
    g[3 * j + d] -= gi[d] + gk[d];
  }
  return e;
}

/** Adds the gradient of a torsion term (Blondel and Karplus, J. Comput. Chem. 1996, 17, 1132), returns its energy. */
function torsionTerm(x: Float64Array, g: Float64Array, t: TorsionTerm): number {
  const { i, j, k, l } = t;
  const P = (a: number): Vec => [x[3 * a], x[3 * a + 1], x[3 * a + 2]];
  const F = sub(P(i), P(j));
  const G = sub(P(j), P(k));
  const H = sub(P(l), P(k));
  const A = cross(F, G);
  const B = cross(H, G);
  const lg = Math.hypot(G[0], G[1], G[2]) || 1e-9;
  const a2 = Math.max(dot(A, A), 1e-12);
  const b2 = Math.max(dot(B, B), 1e-12);
  const phi = Math.atan2(dot(cross(B, A), G) / lg, dot(A, B));
  const [e, de] = t.f(phi);
  const fg = dot(F, G);
  const hg = dot(H, G);
  for (let d = 0; d < 3; d++) {
    const di = (-lg / a2) * A[d];
    const dl = (lg / b2) * B[d];
    const dj = (lg / a2) * A[d] + (fg / (a2 * lg)) * A[d] - (hg / (b2 * lg)) * B[d];
    const dk = -(lg / b2) * B[d] - (fg / (a2 * lg)) * A[d] + (hg / (b2 * lg)) * B[d];
    g[3 * i + d] += de * di;
    g[3 * j + d] += de * dj;
    g[3 * k + d] += de * dk;
    g[3 * l + d] += de * dl;
  }
  return e;
}

function dotN(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

const clamp = (c: number) => Math.max(-1, Math.min(1, c));

function sub(a: Vec, b: Vec): Vec {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function centroidOf(x: Float64Array, ids: number[]): Vec {
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const i of ids) {
    cx += x[3 * i];
    cy += x[3 * i + 1];
    cz += x[3 * i + 2];
  }
  return [cx / ids.length, cy / ids.length, cz / ids.length];
}

export function cosAngle(x: Float64Array, i: number, j: number, k: number): number {
  const ax = x[3 * i] - x[3 * j];
  const ay = x[3 * i + 1] - x[3 * j + 1];
  const az = x[3 * i + 2] - x[3 * j + 2];
  const bx = x[3 * k] - x[3 * j];
  const by = x[3 * k + 1] - x[3 * j + 1];
  const bz = x[3 * k + 2] - x[3 * j + 2];
  return clamp((ax * bx + ay * by + az * bz) / (Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz) || 1e-9));
}

/** Dihedral angle i-j-k-l (radians). */
export function dihedral(x: Float64Array, i: number, j: number, k: number, l: number): number {
  const b1: Vec = [x[3 * j] - x[3 * i], x[3 * j + 1] - x[3 * i + 1], x[3 * j + 2] - x[3 * i + 2]];
  const b2: Vec = [x[3 * k] - x[3 * j], x[3 * k + 1] - x[3 * j + 1], x[3 * k + 2] - x[3 * j + 2]];
  const b3: Vec = [x[3 * l] - x[3 * k], x[3 * l + 1] - x[3 * k + 1], x[3 * l + 2] - x[3 * k + 2]];
  const n1 = cross(b1, b2);
  const n2 = cross(b2, b3);
  const m1 = cross(n1, norm(b2));
  return Math.atan2(dot(m1, n2), dot(n1, n2));
}

function cross(a: Vec, b: Vec): Vec {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
