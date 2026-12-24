/**
 * Bonds from 3D coordinates (an output geometry of Gaussian or ORCA): connectivity from
 * covalent radii, bond orders from the valences of the main-group atoms, formal charges where
 * the valences require them, and bonds to metals as dative (donor → metal) or single bonds.
 * Written as a V3000 Molfile with the 3D coordinates, so that RDKit takes the stereo from 3D.
 */
import type { Atom3D } from './geometry3d';
import { isMetal } from '../model/elements';

/** Covalent radii in Å (Cordero et al., Dalton Trans. 2008, 2832; sp3 C). */
const RADII: Record<string, number> = {
  H: 0.31, He: 0.28, Li: 1.28, Be: 0.96, B: 0.84, C: 0.76, N: 0.71, O: 0.66, F: 0.57, Ne: 0.58, Na: 1.66, Mg: 1.41, Al: 1.21, Si: 1.11, P: 1.07,
  S: 1.05, Cl: 1.02, Ar: 1.06, K: 2.03, Ca: 1.76, Sc: 1.7, Ti: 1.6, V: 1.53, Cr: 1.39, Mn: 1.39, Fe: 1.32, Co: 1.26, Ni: 1.24, Cu: 1.32, Zn: 1.22,
  Ga: 1.22, Ge: 1.2, As: 1.19, Se: 1.2, Br: 1.2, Kr: 1.16, Rb: 2.2, Sr: 1.95, Y: 1.9, Zr: 1.75, Nb: 1.64, Mo: 1.54, Tc: 1.47, Ru: 1.46, Rh: 1.42,
  Pd: 1.39, Ag: 1.45, Cd: 1.44, In: 1.42, Sn: 1.39, Sb: 1.39, Te: 1.38, I: 1.39, Xe: 1.4, Cs: 2.44, Ba: 2.15, La: 2.07, Hf: 1.75, Ta: 1.7, W: 1.62,
  Re: 1.51, Os: 1.44, Ir: 1.41, Pt: 1.36, Au: 1.36, Hg: 1.32, Tl: 1.45, Pb: 1.46, Bi: 1.48,
};

/** Usual valences of the main-group atoms, by number of bonded neighbours (first fitting one). */
function targetValence(el: string, degree: number): number | null {
  switch (el) {
    case 'H':
    case 'F':
    case 'Cl':
    case 'Br':
    case 'I':
      return degree > 1 ? degree : 1;
    case 'B':
    case 'Al':
      return 3;
    case 'C':
    case 'Si':
    case 'Ge':
    case 'Sn':
      return 4;
    case 'N':
    case 'As':
      return 3;
    case 'P':
      return degree > 3 ? 5 : 3;
    case 'O':
      return 2;
    case 'S':
    case 'Se':
    case 'Te':
      return degree > 3 ? 6 : degree === 3 ? 4 : 2;
    default:
      return null;
  }
}

export interface PerceivedBond {
  a: number;
  b: number;
  order: 1 | 2 | 3;
  /** Donor → metal (a = donor). */
  dative?: boolean;
}

export interface Perceived {
  bonds: PerceivedBond[];
  /** Formal charge per atom. */
  charges: number[];
  /** Sum of the formal charges does not match the charge of the calculation. */
  chargeMismatch: boolean;
}

export function perceiveBonds(atoms: readonly Atom3D[], totalCharge = 0): Perceived {
  const n = atoms.length;
  const r = (el: string) => RADII[el] ?? 1.5;
  const dist = (i: number, j: number) => Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y, atoms[i].z - atoms[j].z);
  // Connectivity: closer than the sum of the radii + 0.45 Å (Open Babel's tolerance).
  const pairs: { a: number; b: number; d: number; rel: number }[] = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const d = dist(i, j);
      const lim = r(atoms[i].el) + r(atoms[j].el);
      if (d > 0.4 && d < lim + 0.45) pairs.push({ a: i, b: j, d, rel: d / lim });
    }
  pairs.sort((p, q) => p.rel - q.rel);
  // A hydrogen bonds to its nearest partner only (no H bridges, except to metals: hydrides).
  const hTaken = new Set<number>();
  const kept: typeof pairs = [];
  for (const p of pairs) {
    const hs = [p.a, p.b].filter((x) => atoms[x].el === 'H');
    const other = (h: number) => (h === p.a ? p.b : p.a);
    if (hs.some((h) => hTaken.has(h) && !isMetal(atoms[other(h)].el))) continue;
    for (const h of hs) if (!isMetal(atoms[other(h)].el)) hTaken.add(h);
    kept.push(p);
  }
  const metal = atoms.map((a) => isMetal(a.el));
  const organic = kept.filter((p) => !metal[p.a] && !metal[p.b]);
  const toMetal = kept.filter((p) => metal[p.a] !== metal[p.b]);
  const metalMetal = kept.filter((p) => metal[p.a] && metal[p.b]);
  const order = new Map<(typeof kept)[number], number>(organic.map((p) => [p, 1]));
  const degree = new Array(n).fill(0);
  for (const p of organic) (degree[p.a]++, degree[p.b]++);
  const charges = new Array(n).fill(0);
  const target = atoms.map((a, i) => {
    const t = targetValence(a.el, degree[i]);
    if (t === null) return degree[i];
    // Ammonium-type nitrogen (four bonds): N+.
    if (a.el === 'N' && degree[i] === 4) {
      charges[i] = 1;
      return 4;
    }
    // Nitro groups and N-oxides: N+ with a terminal oxygen.
    if (a.el === 'N' && degree[i] === 3 && organic.some((p) => (p.a === i || p.b === i) && atoms[p.a === i ? p.b : p.a].el === 'O' && degree[p.a === i ? p.b : p.a] === 1)) {
      charges[i] = 1;
      return 4;
    }
    if ((a.el === 'O' || a.el === 'S') && degree[i] === 3) {
      charges[i] = 1; // oxonium
      return 3;
    }
    return Math.max(t, degree[i]);
  });
  const used = (i: number) => organic.reduce((s, p) => s + (p.a === i || p.b === i ? order.get(p)! : 0), 0);
  const deficit = (i: number) => (metal[i] ? 0 : target[i] - used(i));
  // Multiple bonds: repeatedly raise a bond between two atoms that both lack valence, starting
  // with the atom that has the fewest such partners (Kekulé structures come out right), the
  // shortest bond first.
  for (let guard = 0; guard < 4 * n; guard++) {
    const cand = organic.filter((p) => order.get(p)! < 3 && deficit(p.a) > 0 && deficit(p.b) > 0);
    if (!cand.length) break;
    const options = (i: number) => cand.filter((p) => p.a === i || p.b === i).length;
    cand.sort((p, q) => Math.min(options(p.a), options(p.b)) - Math.min(options(q.a), options(q.b)) || p.rel - q.rel);
    const p = cand[0];
    order.set(p, order.get(p)! + 1);
  }
  // Leftover pairs (an odd start in a ring): flip an alternating path between two deficient atoms.
  const deficient = () => atoms.map((_, i) => i).filter((i) => deficit(i) > 0 && !metal[i]);
  for (let round = 0; round < n; round++) {
    const left = deficient();
    if (left.length < 2) break;
    let flipped = false;
    for (const start of left) {
      const path = alternatingPath(start, organic, order, (i) => i !== start && deficit(i) > 0);
      if (path) {
        path.forEach((p, k) => order.set(p, order.get(p)! + (k % 2 === 0 ? 1 : -1)));
        flipped = true;
        break;
      }
    }
    if (!flipped) break;
  }
  // Carbonyl and isocyanide ligands: M←C≡O, M←C≡N–R (the carbon bonded only to the metal and O/N).
  // The carbon's deficit is then 0, so the bond to the metal becomes dative below.
  for (const p of toMetal) {
    const c = metal[p.a] ? p.b : p.a;
    if (atoms[c].el !== 'C' || degree[c] !== 1 || deficit(c) !== 2) continue;
    const q = organic.find((x) => x.a === c || x.b === c)!;
    const o = q.a === c ? q.b : q.a;
    if ((atoms[o].el === 'O' && order.get(q) === 2) || (atoms[o].el === 'N' && order.get(q) === 2 && degree[o] === 2)) {
      // Written with formal charges (C−, O+ / N+), as RDKit and the valence rules need them.
      order.set(q, 3);
      target[c] = 3; // lone pair to the metal
      target[o] = atoms[o].el === 'O' ? 3 : 4;
      charges[c] -= 1;
      charges[o] += 1;
    }
  }
  // Atoms that still lack a bond: O−, S−, N− (or C− in carbanion ligands); a metal bond may fill it.
  const bonds: PerceivedBond[] = organic.map((p) => ({ a: p.a, b: p.b, order: order.get(p)! as 1 | 2 | 3 }));
  for (const p of toMetal) {
    const lig = metal[p.a] ? p.b : p.a;
    const m = metal[p.a] ? p.a : p.b;
    if (deficit(lig) > 0) {
      target[lig]--; // the metal bond takes the missing valence (σ-alkyl, halide, alkoxide)
      bonds.push({ a: lig, b: m, order: 1 });
    } else bonds.push({ a: lig, b: m, order: 1, dative: true });
  }
  for (const p of metalMetal) bonds.push({ a: p.a, b: p.b, order: 1 });
  for (let i = 0; i < n; i++) {
    if (metal[i]) continue;
    const d = deficit(i);
    if (d > 0 && ['O', 'S', 'N', 'C', 'Se', 'P'].includes(atoms[i].el)) charges[i] -= d;
  }
  // Metals carry the rest of the total charge.
  const sum = charges.reduce((s, c) => s + c, 0);
  const metals = atoms.map((_, i) => i).filter((i) => metal[i]);
  if (metals.length && sum !== totalCharge) charges[metals[0]] += totalCharge - sum;
  const finalSum = charges.reduce((s, c) => s + c, 0);
  return { bonds, charges, chargeMismatch: finalSum !== totalCharge };
}

/** Alternating path from `start`: raise, lower, raise… ending at an atom that accepts. */
function alternatingPath<P extends { a: number; b: number }>(start: number, bonds: P[], order: Map<P, number>, accept: (i: number) => boolean): P[] | null {
  const best: P[][] = [];
  const visit = (at: number, path: P[], seen: Set<number>) => {
    if (best.length || path.length > 24) return;
    const raise = path.length % 2 === 0;
    for (const p of bonds) {
      if (p.a !== at && p.b !== at) continue;
      const next = p.a === at ? p.b : p.a;
      if (seen.has(next)) continue;
      const o = order.get(p)!;
      if (raise ? o >= 3 : o <= 1) continue;
      const np = [...path, p];
      if (raise && accept(next)) {
        best.push(np);
        return;
      }
      seen.add(next);
      visit(next, np, seen);
      seen.delete(next);
      if (best.length) return;
    }
  };
  visit(start, [], new Set([start]));
  return best[0] ?? null;
}

/** V3000 Molfile with 3D coordinates (all atoms, H included) and the perceived bonds. */
export function molblock3D(atoms: readonly Atom3D[], p: Perceived, title = ''): string {
  const f = (v: number) => v.toFixed(4);
  const lines = [title.replace(/[\r\n]+/g, ' '), '  CSZ     3D', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${atoms.length} ${p.bonds.length} 0 0 0`, 'M  V30 BEGIN ATOM'];
  // Valence stated for every non-metal atom, so that RDKit adds no hydrogens: the output's
  // hydrogens are all there is (VAL=-1 means none).
  const val = atoms.map(() => 0);
  for (const b of p.bonds) {
    if (b.dative) continue;
    val[b.a] += b.order;
    val[b.b] += b.order;
  }
  atoms.forEach((a, i) => {
    const v = isMetal(a.el) ? '' : ` VAL=${val[i] || -1}`;
    lines.push(`M  V30 ${i + 1} ${a.el} ${f(a.x)} ${f(a.y)} ${f(a.z)} 0${p.charges[i] ? ` CHG=${p.charges[i]}` : ''}${v}`);
  });
  lines.push('M  V30 END ATOM', 'M  V30 BEGIN BOND');
  p.bonds.forEach((b, i) => lines.push(`M  V30 ${i + 1} ${b.dative ? 9 : b.order} ${b.a + 1} ${b.b + 1}`));
  lines.push('M  V30 END BOND', 'M  V30 END CTAB', 'M  END');
  return lines.join('\n');
}
