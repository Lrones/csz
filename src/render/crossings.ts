/** Crossing bonds: where the lower of two crossing bonds gets a gap. */
import type { Atom, Bond, Point } from '../model/molecule';
import type { Ctx } from './state';
import { doubleBondSide, crossClearance, bondLines, crossRank } from './bonds';

/**
 * Bonds that cross another bond (not at a shared atom) and lie below it: for each, the upper
 * bonds to cut out along, with the width of the gap (the upper bond's drawn width plus a
 * clearance on both sides). Ties: the bond drawn later lies on top.
 */
export function crossingGaps(ctx: Ctx): Map<number, { p: Point; q: Point; width: number }[]> {
  const { mol, o } = ctx;
  const s = o.style;
  const out = new Map<number, { p: Point; q: Point; width: number }[]>();
  const bonds = [...mol.bonds.values()];
  const seg = bonds.map((b) => [ctx.pos(mol.atom(b.a)), ctx.pos(mol.atom(b.b))]);
  const cross = (u: Point, v: Point) => u.x * v.y - u.y * v.x;
  const width = (b: Bond) => {
    const lw = s.lineWidth;
    if ((b.stereo === 'bold' && b.order === 1) || b.stereo === 'wedge') return Math.max(s.boldWidth, lw);
    if (b.order > 1 && !ctx.aroBonds.has(b.id)) {
      const bl = bondLines(s, b);
      return (b.order - 1) * bl.spacing + bl.width;
    }
    return lw;
  };
  /** Offset from the bond line to the middle of what is drawn (one-sided double bonds). */
  const bandShift = (b: Bond, sg: Point[]): Point => {
    if (b.order !== 2 || ctx.aroBonds.has(b.id) || b.stereo === 'wedge') return { x: 0, y: 0 };
    const side = doubleBondSide(ctx, b);
    const l = Math.hypot(sg[1].x - sg[0].x, sg[1].y - sg[0].y) || 1;
    const h = (side * bondLines(s, b).spacing) / 2;
    return { x: (-(sg[1].y - sg[0].y) / l) * h, y: ((sg[1].x - sg[0].x) / l) * h };
  };
  // Atoms drawn (almost) on top of each other count as one corner: bonds meeting there do not
  // cross (two rings drawn over each other, a vertex of one on a vertex of the other).
  const nearR = 0.25 * s.bondLength;
  const nearCache = new Map<string, boolean>();
  const near = (x: number, y: number): boolean => {
    if (x === y) return true;
    const key = x < y ? `${x},${y}` : `${y},${x}`;
    let v = nearCache.get(key);
    if (v === undefined) {
      const [px, py] = [ctx.pos(mol.atom(x)), ctx.pos(mol.atom(y))];
      v = !ctx.boxes.get(x) && !ctx.boxes.get(y) && Math.hypot(px.x - py.x, px.y - py.y) < nearR;
      nearCache.set(key, v);
    }
    return v;
  };
  const meet = (b1: Bond, b2: Bond) => near(b1.a, b2.a) || near(b1.a, b2.b) || near(b1.b, b2.a) || near(b1.b, b2.b);
  const shifted = bonds.map((b, i) => {
    const sh = bandShift(b, seg[i]);
    return seg[i].map((q) => ({ x: q.x + sh.x, y: q.y + sh.y }));
  });
  // Pairs already settled by a vertex lying on a bond: "lower:upper".
  const under = new Set<string>();
  // An unlabelled atom that lies on (or right next to) another bond: its bonds run under that
  // bond, so all of them get the gap, not only the one that crosses it. Otherwise the vertex
  // would touch the upper bond and look bonded to it.
  // Atoms on a grid of cells one bond length wide, to find those near a bond quickly.
  const atomList = [...mol.atoms.values()];
  const cell = s.bondLength || 1;
  const grid = new Map<string, number[]>();
  atomList.forEach((at, i) => {
    const q = ctx.pos(at);
    const key = `${Math.floor(q.x / cell)},${Math.floor(q.y / cell)}`;
    const list = grid.get(key);
    if (list) list.push(i);
    else grid.set(key, [i]);
  });
  /** Atoms in the box (pt), in the order of `mol.atoms`. */
  const atomsIn = (x1: number, y1: number, x2: number, y2: number): Atom[] => {
    const found: number[] = [];
    for (let gx = Math.floor(x1 / cell); gx <= Math.floor(x2 / cell); gx++)
      for (let gy = Math.floor(y1 / cell); gy <= Math.floor(y2 / cell); gy++) for (const i of grid.get(`${gx},${gy}`) ?? []) found.push(i);
    return found.sort((p, q) => p - q).map((i) => atomList[i]);
  };
  for (const [ui, up] of bonds.entries()) {
    // The drawn band of the upper bond (beside the bond line for a one-sided double bond).
    const [pa, pb] = shifted[ui];
    const lu = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    const e = { x: (pb.x - pa.x) / lu, y: (pb.y - pa.y) / lu };
    const gap = width(up) + 2 * crossClearance(s);
    // Only atoms within gap / 2 of the band can lie on it.
    const r = gap / 2 + 1e-6;
    for (const at of atomsIn(Math.min(pa.x, pb.x) - r, Math.min(pa.y, pb.y) - r, Math.max(pa.x, pb.x) + r, Math.max(pa.y, pb.y) + r)) {
      if (near(at.id, up.a) || near(at.id, up.b) || ctx.boxes.get(at.id)) continue;
      const q = ctx.pos(at);
      const along = (q.x - pa.x) * e.x + (q.y - pa.y) * e.y;
      if (along <= 0.05 * lu || along >= 0.95 * lu) continue;
      const off = Math.abs(cross(e, { x: q.x - pa.x, y: q.y - pa.y }));
      if (off >= gap / 2) continue;
      const X = { x: pa.x + e.x * along, y: pa.y + e.y * along };
      for (const lb of mol.bondsOf(at.id)) {
        if (meet(lb, up)) continue;
        if (crossRank(lb) > crossRank(up)) continue;
        const o = ctx.pos(mol.atom(lb.a === at.id ? lb.b : lb.a));
        const lo = Math.hypot(o.x - q.x, o.y - q.y) || 1;
        const sin0 = Math.abs(cross(e, { x: (o.x - q.x) / lo, y: (o.y - q.y) / lo }));
        // A bond lying along the upper one (two rings drawn over each other) is not cut: both
        // would vanish where they overlap. They are drawn on top of each other instead.
        if (sin0 < 0.2) continue;
        const sin = Math.max(0.3, sin0);
        const half = (width(lb) / 2 + gap / 2) / sin + off + s.lineWidth;
        const hp = { x: X.x - e.x * half, y: X.y - e.y * half };
        const hq = { x: X.x + e.x * half, y: X.y + e.y * half };
        out.set(lb.id, [...(out.get(lb.id) ?? []), { p: hp, q: hq, width: gap }]);
        under.add(`${lb.id}:${up.id}`);
      }
    }
  }
  // Pairs of bonds whose bands' boxes overlap (only those can cross), found by a sweep along x
  // and then taken in the order of `mol.bonds`.
  const box = shifted.map(([p, q]) => ({ x1: Math.min(p.x, q.x), x2: Math.max(p.x, q.x), y1: Math.min(p.y, q.y), y2: Math.max(p.y, q.y) }));
  const byX = box.map((_, i) => i).sort((p, q) => box[p].x1 - box[q].x1);
  const pairs: [number, number][] = [];
  for (let m = 0; m < byX.length; m++) {
    const bm = box[byX[m]];
    for (let n = m + 1; n < byX.length && box[byX[n]].x1 <= bm.x2; n++) {
      const bn = box[byX[n]];
      if (bn.y1 > bm.y2 || bn.y2 < bm.y1) continue;
      pairs.push(byX[m] < byX[n] ? [byX[m], byX[n]] : [byX[n], byX[m]]);
    }
  }
  pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  for (const [i, j] of pairs) {
    {
      const [bi, bj] = [bonds[i], bonds[j]];
      if (meet(bi, bj)) continue;
      // A vertex of one lying on the other already ran it underneath (one consistent order).
      if (under.has(`${bi.id}:${bj.id}`) || under.has(`${bj.id}:${bi.id}`)) continue;
      // Where the drawn bands cross: a one-sided double bond is a band beside its bond line.
      const [p, p2] = shifted[i];
      const [q, q2] = shifted[j];
      const r = { x: p2.x - p.x, y: p2.y - p.y };
      const d = { x: q2.x - q.x, y: q2.y - q.y };
      const den = cross(r, d);
      if (Math.abs(den) < 1e-9) continue;
      const w = { x: q.x - p.x, y: q.y - p.y };
      const t = cross(w, d) / den;
      const u = cross(w, r) / den;
      if (t <= 0.02 || t >= 0.98 || u <= 0.02 || u >= 0.98) continue;
      const iOnTop = crossRank(bi) > crossRank(bj);
      const tie = crossRank(bi) === crossRank(bj);
      const [lower, upper, us] = iOnTop ? [bj, bi, seg[i]] : tie || !iOnTop ? [bi, bj, seg[j]] : [bi, bj, seg[j]];
      const gap = width(upper) + 2 * crossClearance(s);
      // The hole is a short piece of the upper bond centred on the crossing, just long enough to
      // cut straight through the lower bond. Running the hole along the whole upper bond would
      // end it at the upper bond's atom: a crossing near that end was then cut at a slant.
      const X = { x: p.x + r.x * t, y: p.y + r.y * t };
      const lu = Math.hypot(us[1].x - us[0].x, us[1].y - us[0].y) || 1;
      const e = { x: (us[1].x - us[0].x) / lu, y: (us[1].y - us[0].y) / lu };
      const ls = lower === bi ? seg[i] : seg[j];
      const ll = Math.hypot(ls[1].x - ls[0].x, ls[1].y - ls[0].y) || 1;
      const sin = Math.abs(cross(e, { x: (ls[1].x - ls[0].x) / ll, y: (ls[1].y - ls[0].y) / ll })) || 1;
      // A double bond with its second line on one side is a band beside the bond line: the hole
      // follows the upper band, and is long enough for the lower band on either side.
      const C = X;
      const half = (width(lower) + gap / 2) / sin + s.lineWidth;
      const hp = { x: C.x - e.x * half, y: C.y - e.y * half };
      const hq = { x: C.x + e.x * half, y: C.y + e.y * half };
      out.set(lower.id, [...(out.get(lower.id) ?? []), { p: hp, q: hq, width: gap }]);
      // The second line of a lower one-sided double bond is shorter than the bond: a crossing
      // close to one end would leave a stub of it beyond the hole. Cut it away to that end.
      const ish = bandShift(lower, ls);
      if (ish.x || ish.y) {
        const L = ls.map((q) => ({ x: q.x + 2 * ish.x, y: q.y + 2 * ish.y }));
        const dl = { x: L[1].x - L[0].x, y: L[1].y - L[0].y };
        const den2 = cross(e, dl);
        if (Math.abs(den2) > 1e-9) {
          const wv = { x: L[0].x - X.x, y: L[0].y - X.y };
          const v = cross(e, wv) / -den2;
          const at = (f: number) => ({ x: L[0].x + dl.x * f, y: L[0].y + dl.y * f });
          const reach = (0.3 * s.bondLength) / ll;
          const thin = 3 * s.lineWidth;
          if (v > 0 && v < reach) out.get(lower.id)!.push({ p: at(-0.05), q: at(v), width: thin });
          else if (v < 1 && v > 1 - reach) out.get(lower.id)!.push({ p: at(v), q: at(1.05), width: thin });
        }
      }
    }
  }
  return out;
}
