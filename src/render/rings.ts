/** Aromatic rings drawn as a circle (or ellipse) inside the ring. */
import type { Molecule, Point } from '../model/molecule';
import { fmt, type Ctx } from './state';

/**
 * Rings drawn in Kekulé form that read as aromatic: six-membered with three alternating double
 * bonds, or five-membered with two double bonds and N, O, S or Se as the remaining atom.
 */
export function aromaticRings(mol: Molecule, rings = mol.rings()): number[][] {
  return rings.filter((ring) => {
    const bonds = ring.map((id, i) => mol.bondBetween(id, ring[(i + 1) % ring.length]));
    if (bonds.some((b) => !b || b.kind !== 'covalent' || b.stereo !== 'none' || b.order > 2)) return false;
    const doubles = bonds.map((b) => b!.order === 2);
    const n = ring.length;
    // No atom with two double bonds in the ring.
    if (doubles.some((d, i) => d && doubles[(i + 1) % n])) return false;
    const count = doubles.filter(Boolean).length;
    if (n === 6) return count === 3;
    if (n === 5 && count === 2) {
      const free = ring.find((_, i) => !doubles[i] && !doubles[(i + n - 1) % n]);
      return free !== undefined && ['N', 'O', 'S', 'Se'].includes(mol.atom(free).el);
    }
    return false;
  });
}

/** Per-ring circle override: true/false when every bond of the ring agrees, else undefined. */
export function ringCircleOverride(mol: Molecule, ring: number[]): boolean | undefined {
  const vals = ring.map((id, i) => mol.bondBetween(id, ring[(i + 1) % ring.length])?.aroCircle);
  return vals.every((v) => v === true) ? true : vals.every((v) => v === false) ? false : undefined;
}

/**
 * The delocalisation ring inside a polygon (vertices in ring order). A regular ring gets a
 * circle of `fraction` of its inradius; a distorted one an ellipse defined by the vertices
 * (axes from their second moments, same scale), shrunk until it keeps clear of every edge.
 * Returns null for a non-convex ring, where no sensible ellipse exists.
 */
export function ringEllipse(pts: Point[], fraction = 0.62): { cx: number; cy: number; rx: number; ry: number; angle: number } | null {
  const n = pts.length;
  const cx = pts.reduce((s, p) => s + p.x, 0) / n;
  const cy = pts.reduce((s, p) => s + p.y, 0) / n;
  // Convex: all turns the same way.
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [pts[i], pts[(i + 1) % n], pts[(i + 2) % n]];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-9) continue;
    if (sign && Math.sign(z) !== sign) return null;
    sign = Math.sign(z);
  }
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    sxx += (p.x - cx) ** 2;
    syy += (p.y - cy) ** 2;
    sxy += (p.x - cx) * (p.y - cy);
  }
  [sxx, syy, sxy] = [sxx / n, syy / n, sxy / n];
  const tr = (sxx + syy) / 2;
  const d = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy ** 2);
  const l1 = tr + d;
  const l2 = Math.max(tr - d, 1e-12);
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  // A regular n-gon with circumradius R has l1 = l2 = R²/2: map that onto the usual circle.
  const scale = fraction * Math.cos(Math.PI / n) * Math.SQRT2;
  let rx = Math.sqrt(l1) * scale;
  let ry = Math.sqrt(l2) * scale;
  // Keep a margin to every edge (as in the regular case): shrink while the ellipse gets closer.
  const [c, s] = [Math.cos(theta), Math.sin(theta)];
  const reach = (nx: number, ny: number) => Math.hypot(rx * (nx * c + ny * s), ry * (-nx * s + ny * c)); // support function
  let factor = 1;
  for (let i = 0; i < n; i++) {
    const [a, b] = [pts[i], pts[(i + 1) % n]];
    let nx = b.y - a.y;
    let ny = a.x - b.x;
    const l = Math.hypot(nx, ny) || 1;
    [nx, ny] = [nx / l, ny / l];
    const dist = Math.abs((a.x - cx) * nx + (a.y - cy) * ny);
    const allowed = dist * fraction;
    factor = Math.min(factor, allowed / reach(nx, ny));
  }
  rx *= factor;
  ry *= factor;
  return { cx, cy, rx, ry, angle: (theta * 180) / Math.PI };
}

export function ellipseSvg(e: { cx: number; cy: number; rx: number; ry: number; angle: number }, lw: number): string {
  if (Math.abs(e.rx - e.ry) < 0.02 * e.rx) {
    return `<circle cx="${fmt(e.cx)}" cy="${fmt(e.cy)}" r="${fmt((e.rx + e.ry) / 2)}" fill="none" stroke="#000" stroke-width="${fmt(lw)}"/>`;
  }
  return `<ellipse cx="${fmt(e.cx)}" cy="${fmt(e.cy)}" rx="${fmt(e.rx)}" ry="${fmt(e.ry)}" transform="rotate(${fmt(e.angle)} ${fmt(e.cx)} ${fmt(e.cy)})" fill="none" stroke="#000" stroke-width="${fmt(lw)}"/>`;
}

export function drawRingCircle(ctx: Ctx, ring: number[]): void {
  const e = ringEllipse(ring.map((id) => ctx.pos(ctx.mol.atom(id))));
  if (e) ctx.out.push(ellipseSvg(e, ctx.o.style.lineWidth));
}
