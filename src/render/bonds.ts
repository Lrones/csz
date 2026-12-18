/** Drawing bonds: lines, double bond placement, wedges, bold bonds and their joins, η bonds. */
import { elementColor } from '../model/elements';
import type { Atom, Bond, Point } from '../model/molecule';
import type { DrawingStyle } from './style';
import { hasLabel, clipAt } from './labels';
import { fmt, hapticMode, type Ctx } from './state';
import { ringEllipse, ellipseSvg } from './rings';

/**
 * A short colour blend from p (colour cp) to q (colour cq) around the middle, as a paint
 * reference. User-space coordinates, so it also works on perfectly horizontal lines.
 */
/** Records where a half-coloured bond changes colour (see Ctx.split); not for end fades. */
function noteSplit(ctx: Ctx, p: Point, q: Point): void {
  if (ctx.split && !ctx.split.at && !ctx.fade) ctx.split.at = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
}

export function gradientPaint(ctx: Ctx, p: Point, q: Point, cp: string, cq: string): string {
  noteSplit(ctx, p, q);
  ctx.grad = (ctx.grad ?? 0) + 1;
  const id = `csz-g${ctx.grad}`;
  // A fade at the end of a fully coloured bond: the same blend length, at the far end.
  const [o1, o2] = ctx.fade === cq ? ['0.8', '1'] : ctx.fade === cp ? ['0', '0.2'] : ['0.4', '0.6'];
  ctx.out.push(
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}">` +
      `<stop offset="${o1}" stop-color="${cp}"/><stop offset="${o2}" stop-color="${cq}"/></linearGradient>`,
  );
  return `url(#${id})`;
}

export function color(ctx: Ctx, atom: Atom): string {
  if (atom.color && /^#[0-9a-fA-F]{6}$/.test(atom.color)) return atom.color;
  return elementColor(atom.el, ctx.o.colors);
}

/**
 * Colour of a bond half at `atom`. Bonds are black by default; with element colours an atom
 * can colour its bond halves (colorBonds), and a bond can override that (colored).
 */
export function bondColor(ctx: Ctx, atom: Atom, bond?: Bond, other?: Atom): string {
  if (bond?.color && /^#[0-9a-fA-F]{6}$/.test(bond.color)) return bond.color;
  if (bond?.colored === 'full' && other) {
    // The bond itself asks for one colour: the chosen end, else a heteroatom over carbon,
    // else the first atom of the bond.
    const a = ctx.mol.atom(bond.a);
    const b = ctx.mol.atom(bond.b);
    const from = bond.colorFrom === b.id ? b : bond.colorFrom === a.id ? a : a.el === 'C' && b.el !== 'C' ? b : a;
    return color(ctx, from);
  }
  const mode = (x: Atom) => bond?.colored ?? x.colorBonds ?? ctx.o.bondColoring ?? 'no';
  const own = mode(atom);
  const theirs = other ? mode(other) : 'no';
  // A 'full' atom paints the whole bond; when both ends are 'full', a heteroatom wins over carbon.
  if (other && theirs === 'full' && (own !== 'full' || (atom.el === 'C' && other.el !== 'C'))) return color(ctx, other);
  return own !== 'no' ? color(ctx, atom) : '#000000';
}

/** Length of one half-wave of a wavy bond in pt: about the width of a wedge's wide end, never tiny. */
export function wavyHalfWave(s: DrawingStyle): number {
  return Math.max(Math.max(s.boldWidth, s.lineWidth) * 1.25, s.lineWidth * 3.5);
}

/** Line from p to q; split into two colour halves when the end colours differ. */
export function line(ctx: Ctx, p: Point, q: Point, cp: string, cq: string, width = ctx.o.style.lineWidth, dash = '', cap?: 'butt'): void {
  const attrs = `stroke-width="${fmt(width)}" stroke-linecap="${dash || cap ? 'butt' : (ctx.o.style.lineCap ?? 'round')}"${dash}`;
  if (cp === cq) {
    ctx.out.push(`<line x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}" stroke="${cp}" ${attrs}/>`);
    return;
  }
  if (ctx.o.bondGradient) {
    const paint = gradientPaint(ctx, p, q, cp, cq);
    ctx.out.push(`<line x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}" stroke="${paint}" ${attrs}/>`);
    return;
  }
  noteSplit(ctx, p, q);
  const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  ctx.out.push(`<line x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(m.x)}" y2="${fmt(m.y)}" stroke="${cp}" ${attrs}/>`);
  ctx.out.push(`<line x1="${fmt(m.x)}" y1="${fmt(m.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}" stroke="${cq}" ${attrs}/>`);
}

/** Dashed line that starts and ends with a full dash (at least two dashes). */
export function dashedLine(ctx: Ctx, pa: Point, pb: Point, ca: string, cb: string): void {
  const s = ctx.o.style;
  const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
  const dashLen = Math.min(s.lineWidth * 4, l / 2.7);
  const n = Math.max(2, Math.round((l + dashLen * 0.7) / (dashLen * 1.7)));
  const gap = (l - n * dashLen) / (n - 1);
  line(ctx, pa, pb, ca, cb, s.lineWidth, ` stroke-dasharray="${fmt(dashLen)} ${fmt(Math.max(gap, 0.1))}"`);
}

export function ringFor(ctx: Ctx, bond: Bond): number[] | undefined {
  let best: number[] | undefined;
  for (const r of ctx.rings) {
    const i = r.indexOf(bond.a);
    const j = r.indexOf(bond.b);
    if (i < 0 || j < 0) continue;
    if (Math.abs(i - j) !== 1 && Math.abs(i - j) !== r.length - 1) continue;
    // Prefer the ring with more double bonds (keeps benzene lines inside the aromatic ring).
    if (!best || r.length < best.length) best = r;
  }
  return best;
}

/** +1 / -1: which side (relative to a->b normal) a double bond's second line goes; 0 = centred. */
export function doubleBondSide(ctx: Ctx, bond: Bond): number {
  if (bond.position !== undefined) return bond.position;
  const { mol } = ctx;
  const a = mol.atom(bond.a);
  const b = mol.atom(bond.b);
  const pa = ctx.pos(a);
  const pb = ctx.pos(b);
  const nx = -(pb.y - pa.y);
  const ny = pb.x - pa.x;
  const ring = ringFor(ctx, bond);
  if (ring) {
    const c = mol.centroid(ring);
    const pc = ctx.pos({ ...a, x: c.x, y: c.y });
    return (pc.x - pa.x) * nx + (pc.y - pa.y) * ny > 0 ? 1 : -1;
  }
  const others = [...mol.neighbors(a.id).filter((n) => n.id !== b.id), ...mol.neighbors(b.id).filter((n) => n.id !== a.id)];
  const degA = mol.neighbors(a.id).length;
  const degB = mol.neighbors(b.id).length;
  // Terminal heteroatom (C=O) or both ends branched symmetrically: centre the bond. An
  // aldehyde (the other end has just one more bond) is the exception: the second line goes on
  // the inner side, towards that bond, so that the corner closes without a gap (Leon 2026-12-08).
  if ((degA === 1 && hasLabel(mol, a) && degB !== 2) || (degB === 1 && hasLabel(mol, b) && degA !== 2)) return 0;
  if (degA === 1 && degB === 1) return 0;
  if (degA === 3 || degB === 3) {
    if ((degA === 3 && degB !== 2) || (degB === 3 && degA !== 2)) return 0;
  }
  let side = 0;
  for (const n of others) {
    const pn = ctx.pos(n);
    side += Math.sign((pn.x - pa.x) * nx + (pn.y - pa.y) * ny);
  }
  // A terminal heteroatom in line with the other bond (O=C=O, nitrile-like): centred.
  if (side === 0 && ((degA === 1 && hasLabel(mol, a)) || (degB === 1 && hasLabel(mol, b)))) return 0;
  return side >= 0 ? 1 : -1;
}

/**
 * Wedge-shaped dative arrow: the wedge (or hash) widens from the acceptor towards the donor in
 * front of (behind) the plane, and a plain arrowhead at the acceptor end shows the direction.
 */
export function drawDativeWedge(ctx: Ctx, bond: Bond): void {
  const s = ctx.o.style;
  const donor = ctx.mol.atom(bond.a);
  const acc = ctx.mol.atom(bond.b);
  const pd0 = ctx.pos(donor);
  const pm0 = ctx.pos(acc);
  const pd = clipAt(pd0, pm0, ctx.boxes.get(donor.id) ?? null);
  const pm = clipAt(pm0, pd0, ctx.boxes.get(acc.id) ?? null);
  const col = bondColor(ctx, donor, bond, acc);
  const len = Math.hypot(pd.x - pm.x, pd.y - pm.y) || 1;
  const ux = (pd.x - pm.x) / len;
  const uy = (pd.y - pm.y) / len;
  const nx = -uy;
  const ny = ux;
  const head = Math.max(3.2 * s.lineWidth, s.bondLength * 0.2);
  const hw = head * (2.2 / 5.5);
  const base = { x: pm.x + ux * head, y: pm.y + uy * head };
  if (bond.stereo === 'hash') {
    // Behind the plane: an open (unfilled) arrowhead, its outline inside the filled head's shape.
    const lw = s.lineWidth;
    const tipIn = (lw / 2) * Math.hypot(head, hw) / hw;
    const k = (head - tipIn - lw / 2) / head;
    const tip = { x: pm.x + ux * tipIn, y: pm.y + uy * tipIn };
    const b2 = { x: base.x - ux * (lw / 2), y: base.y - uy * (lw / 2) };
    const hw2 = hw * k;
    ctx.out.push(
      `<path d="M${fmt(tip.x)} ${fmt(tip.y)} L${fmt(b2.x + nx * hw2)} ${fmt(b2.y + ny * hw2)} L${fmt(b2.x - nx * hw2)} ${fmt(b2.y - ny * hw2)} Z" fill="none" stroke="${col}" stroke-width="${fmt(lw)}" stroke-linejoin="miter"/>`,
    );
  } else {
    ctx.out.push(
      `<path d="M${fmt(pm.x)} ${fmt(pm.y)} L${fmt(base.x + nx * hw)} ${fmt(base.y + ny * hw)} L${fmt(base.x - nx * hw)} ${fmt(base.y - ny * hw)} Z" fill="${col}"/>`,
    );
  }
  // The body starts just inside the head and widens to the bold width at the donor.
  const start = { x: base.x - ux * head * 0.27, y: base.y - uy * head * 0.27 };
  const w0 = s.lineWidth / 2;
  const w1 = Math.max(s.boldWidth, s.lineWidth) / 2;
  if (bond.stereo === 'wedge') {
    ctx.out.push(
      `<path d="M${fmt(start.x + nx * w0)} ${fmt(start.y + ny * w0)} L${fmt(pd.x + nx * w1)} ${fmt(pd.y + ny * w1)} ` +
        `L${fmt(pd.x - nx * w1)} ${fmt(pd.y - ny * w1)} L${fmt(start.x - nx * w0)} ${fmt(start.y - ny * w0)} Z" fill="${col}"/>`,
    );
    return;
  }
  const l = Math.hypot(pd.x - base.x, pd.y - base.y);
  const n = Math.max(2, Math.round(l / s.hashSpacing));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const w = w0 + (w1 - w0) * t;
    const cx = base.x + (pd.x - base.x) * t;
    const cy = base.y + (pd.y - base.y) * t;
    ctx.out.push(
      `<line x1="${fmt(cx + nx * w)}" y1="${fmt(cy + ny * w)}" x2="${fmt(cx - nx * w)}" y2="${fmt(cy - ny * w)}" stroke="${col}" stroke-width="${fmt(s.lineWidth)}"/>`,
    );
  }
}

/**
 * White space on each side of the upper bond where bonds cross, and between an η2 line and the
 * bond it points at (Leon 2026-12-07: the same gap for both, a little smaller than before).
 */
export function crossClearance(s: DrawingStyle): number {
  return Math.max(s.lineWidth * 1.3, s.bondLength * 0.05);
}

/**
 * Line width and spacing of a bond's lines: a bold double or triple bond (Leon 2026-12-15) draws
 * every line at the bold width and spaces them so that the white gap between them stays as
 * wide as between normal lines.
 */
export function bondLines(s: DrawingStyle, b: Bond): { width: number; spacing: number } {
  const d = s.bondSpacing * s.bondLength;
  if (b.stereo !== 'bold' || b.order === 1 || b.kind !== 'covalent') return { width: s.lineWidth, spacing: d };
  const width = Math.max(s.boldWidth, s.lineWidth);
  return { width, spacing: d + width - s.lineWidth };
}

/** Stacking rank of a bond where two bonds cross: higher lies on top. */
export function crossRank(b: Bond): number {
  if (b.depth === 'front') return 4;
  if (b.depth === 'back') return 0;
  if (b.stereo === 'bold' || b.stereo === 'wedge') return 3;
  if (b.stereo === 'hash' || b.kind === 'dashed' || b.kind === 'dotted') return 1;
  return 2;
}

/** Convex hull (Andrew's monotone chain), counter-clockwise. */
export function convexHull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Point[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Whether `bond` is a side edge of a ring drawn in perspective (next to its bold front edge). */
export function perspectiveSide(ctx: Ctx, bond: Bond): boolean {
  for (const h of ctx.mol.haptics.values()) {
    const ring = ctx.rings.find((r) => r.length === h.atoms.length && r.every((x) => h.atoms.includes(x)));
    if (!ring || !ring.includes(bond.a) || !ring.includes(bond.b)) continue;
    const edges = ring.map((id, i) => ctx.mol.bondBetween(id, ring[(i + 1) % ring.length]));
    if (edges.some((e) => e?.stereo === 'bold')) return true;
  }
  return false;
}

/**
 * A filled outline; with `grow` > 0 also stroked in its own colour with round joins, which
 * widens it by `grow` on every side and rounds all its corners (round line-end style).
 */
export function filledOutline(pts: Point[], fill: string, grow: number): string {
  const d = `M${pts.map((q) => `${fmt(q.x)} ${fmt(q.y)}`).join(' L')} Z`;
  return grow > 0
    ? `<path d="${d}" fill="${fill}" stroke="${fill}" stroke-width="${fmt(2 * grow)}" stroke-linejoin="round"/>`
    : `<path d="${d}" fill="${fill}"/>`;
}

/**
 * Square line ends: lines that meet at a bare vertex would leave a notch on the outer side of
 * the corner. Each such corner is filled to a sharp mitre (bevelled when very acute), so the
 * lines join in one corner.
 */
export function drawMitreJoins(ctx: Ctx, atoms: Iterable<Atom> = ctx.mol.atoms.values()): void {
  const { mol } = ctx;
  const h = ctx.o.style.lineWidth / 2;
  const plain = (b: Bond) => b.order === 1 && b.kind === 'covalent' && b.stereo === 'none' && b.depth !== 'back';
  for (const at of atoms) {
    if (ctx.boxes.get(at.id)) continue;
    const bonds = mol.bondsOf(at.id);
    const lines = bonds.filter((b) => plain(b) || ctx.aroBonds.has(b.id));
    if (lines.length < 2) continue;
    const p = ctx.pos(at);
    const dirs = lines
      .map((b) => {
        const q = ctx.pos(mol.atom(b.a === at.id ? b.b : b.a));
        const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        return { x: (q.x - p.x) / l, y: (q.y - p.y) / l, t: Math.atan2(q.y - p.y, q.x - p.x), b };
      })
      .sort((u, v) => u.t - v.t);
    // Every bond at the atom, in angular order: only neighbouring plain lines with nothing between them join.
    const all = bonds.map((b) => {
      const q = ctx.pos(mol.atom(b.a === at.id ? b.b : b.a));
      return Math.atan2(q.y - p.y, q.x - p.x);
    });
    for (let i = 0; i < dirs.length; i++) {
      const d1 = dirs[i];
      const d2 = dirs[(i + 1) % dirs.length];
      if (d1 === d2) continue;
      let gap = d2.t - d1.t;
      if (gap <= 0) gap += 2 * Math.PI;
      if (gap >= Math.PI - 1e-6) continue; // the outer side of this pair faces the other way
      if (all.some((t) => {
        let g = t - d1.t;
        if (g <= 1e-9) g += 2 * Math.PI;
        return g < gap - 1e-9;
      })) continue;
      // The outer side lies opposite the bisector.
      const bis = { x: d1.x + d2.x, y: d1.y + d2.y };
      const norm = (d: Point) => {
        const m = { x: -d.y, y: d.x };
        return m.x * bis.x + m.y * bis.y > 0 ? { x: -m.x, y: -m.y } : m;
      };
      const m1 = norm(d1);
      const m2 = norm(d2);
      const e1 = { x: p.x + m1.x * h, y: p.y + m1.y * h };
      const e2 = { x: p.x + m2.x * h, y: p.y + m2.y * h };
      const den = d1.x * d2.y - d1.y * d2.x;
      let pts = [p, e1, e2];
      if (Math.abs(den) > 1e-9) {
        const t = ((e2.x - e1.x) * d2.y - (e2.y - e1.y) * d2.x) / den;
        const x = { x: e1.x + d1.x * t, y: e1.y + d1.y * t };
        if (Math.hypot(x.x - p.x, x.y - p.y) <= 4 * h) pts = [p, e1, x, e2];
      }
      const col = bondColor(ctx, at, d1.b, mol.atom(d1.b.a === at.id ? d1.b.b : d1.b.a));
      ctx.out.push(`<path d="M${pts.map((q) => `${fmt(q.x)} ${fmt(q.y)}`).join(' L')} Z" fill="${col}"/>`);
    }
  }
}

/** Whether another bond at `atom` is a bold single bond (perspective front edge). */
/**
 * A bond drawn with a bold band on its axis: a bold single bond, and the axis line of a bold
 * triple or off-centre bold double bond. Lines and bands meet such a band in mitred corners.
 */
export function boldBand(ctx: Ctx, b: Bond): boolean {
  if (b.stereo !== 'bold' || b.kind !== 'covalent') return false;
  if (b.order === 1 || b.order === 3) return true;
  return b.order === 2 && doubleBondSide(ctx, b) !== 0;
}

export function meetsBold(ctx: Ctx, atom: number, bondId: number): boolean {
  return ctx.mol.bondsOf(atom).some((b) => b.id !== bondId && boldBand(ctx, b));
}

export function drawBond(ctx: Ctx, bond: Bond): void {
  // A dative bond drawn in perspective: a wedge/hash starting at the acceptor (the metal, the
  // stereocentre), with the arrowhead at its narrow end when arrows are shown.
  if (bond.kind === 'dative' && (bond.stereo === 'wedge' || bond.stereo === 'hash') && bond.order === 1) {
    if (!ctx.o.dativeArrows) return drawBond(ctx, { ...bond, a: bond.b, b: bond.a, kind: 'covalent' });
    return drawDativeWedge(ctx, bond);
  }
  // A fully coloured bond between atoms of different colours can fade into the other atom's
  // colour at that atom's end: drawn as a two-coloured bond whose gradient sits at the end.
  const end = endFade(ctx, bond);
  if (!end) return drawBondLines(ctx, bond);
  const o = ctx.o;
  ctx.o = { ...o, bondGradient: true };
  ctx.fade = end.color;
  try {
    drawBondLines(ctx, bond, end);
  } finally {
    ctx.o = o;
    ctx.fade = undefined;
  }
}

/** The atom end where a fully coloured bond fades into that atom's own colour, if it does. */
export function endFade(ctx: Ctx, bond: Bond): { atom: number; color: string } | null {
  if (!ctx.o.endGradient || bond.color || bond.kind === 'dative' || bond.kind === 'dotted') return null;
  const a = ctx.mol.atom(bond.a);
  const b = ctx.mol.atom(bond.b);
  const c = bondColor(ctx, a, bond, b);
  if (c !== bondColor(ctx, b, bond, a)) return null;
  const ka = color(ctx, a);
  const kb = color(ctx, b);
  if (ka === kb) return null;
  if (ka === c) return { atom: b.id, color: kb };
  if (kb === c) return { atom: a.id, color: ka };
  return null;
}

export function drawBondLines(ctx: Ctx, bond: Bond, fade?: { atom: number; color: string }): void {
  const { mol, o } = ctx;
  const s = o.style;
  const a = mol.atom(bond.a);
  const b = mol.atom(bond.b);
  const pa0 = ctx.pos(a);
  const pb0 = ctx.pos(b);
  const ba = ctx.boxes.get(a.id) ?? null;
  const bb = ctx.boxes.get(b.id) ?? null;
  const pa = clipAt(pa0, pb0, ba);
  const pb = clipAt(pb0, pa0, bb);
  const ca = fade?.atom === a.id ? fade.color : bondColor(ctx, a, bond, b);
  const cb = fade?.atom === b.id ? fade.color : bondColor(ctx, b, bond, a);
  const len = Math.hypot(pb0.x - pa0.x, pb0.y - pa0.y) || 1;
  const ux = (pb0.x - pa0.x) / len;
  const uy = (pb0.y - pa0.y) / len;
  const nx = -uy;
  const ny = ux;
  // Line spacing and width: wider for bold double and triple bonds.
  const { spacing: d, width: lw } = bondLines(s, bond);

  // A hidden edge of a cage drawn in perspective: dashed like the back edges in the IUPAC drawings.
  if (bond.depth === 'back' && bond.kind === 'covalent' && bond.order === 1 && bond.stereo === 'none') return dashedLine(ctx, pa, pb, ca, cb);

  if (bond.kind === 'dashed' || bond.kind === 'dotted') {
    // Dashes start and end with a full dash; dots are round dots of line width.
    const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (bond.kind === 'dashed') return dashedLine(ctx, pa, pb, ca, cb);
    const n = Math.max(2, Math.round(l / (s.lineWidth * 3)));
    const step = l / n;
    return void ctx.out.push(
      `<line x1="${fmt(pa.x)}" y1="${fmt(pa.y)}" x2="${fmt(pb.x)}" y2="${fmt(pb.y)}" stroke="${ca}" stroke-width="${fmt(s.lineWidth * 1.3)}" stroke-linecap="round" stroke-dasharray="0 ${fmt(step)}"/>`,
    );
  }

  if (bond.kind === 'dative') {
    if (!o.dativeArrows) return line(ctx, pa, pb, ca, cb);
    const head = Math.max(3.2 * s.lineWidth, s.bondLength * 0.2);
    // Same shape as the toolbar pictogram: a plain filled triangle, half-width : length = 2.2 : 5.5.
    const hw = head * (2.2 / 5.5);
    const base = { x: pb.x - ux * head, y: pb.y - uy * head };
    line(ctx, pa, { x: base.x + ux * head * 0.27, y: base.y + uy * head * 0.27 }, ca, ca);
    ctx.out.push(
      `<path d="M${fmt(pb.x)} ${fmt(pb.y)} L${fmt(base.x + nx * hw)} ${fmt(base.y + ny * hw)} ` +
        `L${fmt(base.x - nx * hw)} ${fmt(base.y - ny * hw)} Z" fill="${ca}"/>`,
    );
    return;
  }

  if (bond.stereo === 'bold' && bond.order === 1) {
    // Bold bond: a filled band whose ends are cut along the adjacent bonds, so nothing sticks out.
    // With round line ends the band is drawn half a line width narrower and stroked with round
    // joins: every corner (free ends and where it meets other lines) is rounded like a line cap.
    const sh = (s.lineCap ?? 'round') === 'round' ? s.lineWidth / 2 : 0;
    const w = Math.max(s.boldWidth, s.lineWidth) / 2 - sh;
    const [a1, a2, am] = boldEnd(ctx, a, b, pa, ba ? null : bond.id, w, sh);
    const [b2, b1, bm] = boldEnd(ctx, b, a, pb, bb ? null : bond.id, w, sh);
    const extra = (q: Point | null) => (q ? [q] : []);
    const poly = (pts: Point[], fill: string) => ctx.out.push(filledOutline(pts, fill, sh));
    if (ca === cb) poly([a1, b1, ...extra(bm), b2, a2, ...extra(am)], ca);
    else if (o.bondGradient) poly([a1, b1, ...extra(bm), b2, a2, ...extra(am)], gradientPaint(ctx, pa, pb, ca, cb));
    else {
      const mid = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      noteSplit(ctx, mid(a1, a2), mid(b1, b2));
      poly([a1, mid(a1, b1), mid(a2, b2), a2, ...extra(am)], ca);
      poly([mid(a1, b1), b1, ...extra(bm), b2, mid(a2, b2)], cb);
    }
    return;
  }

  if (bond.stereo === 'wavy' && bond.order === 1) {
    // Wavy bond (IUPAC ST-1.2, configuration unknown): a row of alternating half circles
    // along the bond, starting at atom a. Whole half-waves, so both ends lie on the bond axis.
    const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const n = Math.max(2, Math.round(l / wavyHalfWave(s)));
    const amp = wavyHalfWave(s) * 0.55;
    const step = l / n;
    let d = `M${fmt(pa.x)} ${fmt(pa.y)}`;
    for (let i = 0; i < n; i++) {
      const sgn = i % 2 ? -1 : 1;
      const t0 = i * step;
      const c1 = { x: pa.x + ux * (t0 + step * 0.05) + nx * amp * sgn * 1.33, y: pa.y + uy * (t0 + step * 0.05) + ny * amp * sgn * 1.33 };
      const c2 = { x: pa.x + ux * (t0 + step * 0.95) + nx * amp * sgn * 1.33, y: pa.y + uy * (t0 + step * 0.95) + ny * amp * sgn * 1.33 };
      const e = { x: pa.x + ux * (t0 + step), y: pa.y + uy * (t0 + step) };
      d += ` C${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(e.x)} ${fmt(e.y)}`;
    }
    const paint = ca === cb ? ca : gradientPaint(ctx, pa, pb, ca, cb);
    ctx.out.push(`<path d="${d}" fill="none" stroke="${paint}" stroke-width="${fmt(s.lineWidth)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    return;
  }

  if (bond.stereo === 'wedge' && bond.order === 1) {
    // The narrow end is exactly as wide as a normal line, never thinner; the wide end is the bold width.
    const w0 = s.lineWidth / 2;
    const w1 = Math.max(s.boldWidth, s.lineWidth) / 2;
    const at = (t: number, sgn: number): Point => {
      const w = w0 + (w1 - w0) * t;
      return { x: pa.x + (pb.x - pa.x) * t + nx * w * sgn, y: pa.y + (pb.y - pa.y) * t + ny * w * sgn };
    };
    const poly = (pts: Point[], fill: string) =>
      ctx.out.push(`<path d="M${pts.map((q) => `${fmt(q.x)} ${fmt(q.y)}`).join(' L')} Z" fill="${fill}"/>`);
    // The wide end at a bare vertex with other bonds is cut along them like a bold bond, so the
    // wedge and the lines there form clean corners (no flat end with notches beside it).
    let wide: Point[] = [at(1, 1), at(1, -1)];
    if (!bb && ctx.mol.bondsOf(b.id).length > 1) {
      const [b2, b1, bm] = boldEnd(ctx, b, a, pb, bond.id, w1);
      wide = [b1, ...(bm ? [bm] : []), b2];
    }
    // Two colours: a short gradient like the other bonds, or two halves.
    if (ca === cb) poly([at(0, 1), ...wide, at(0, -1)], ca);
    else if (o.bondGradient) poly([at(0, 1), ...wide, at(0, -1)], gradientPaint(ctx, pa, pb, ca, cb));
    else {
      poly([at(0, 1), at(0.5, 1), at(0.5, -1), at(0, -1)], ca);
      poly([at(0.5, 1), ...wide, at(0.5, -1)], cb);
    }
    return;
  }
  if (bond.stereo === 'hash' && bond.order === 1) {
    const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const n = Math.max(2, Math.round(l / s.hashSpacing));
    const paint = ca !== cb && o.bondGradient ? gradientPaint(ctx, pa, pb, ca, cb) : null;
    // A hash at both ends, where the plain wedge would start and end.
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      // Hash lines grow from the normal line width (never thinner) to the bold width.
      const w = s.lineWidth / 2 + (Math.max(s.boldWidth, s.lineWidth) / 2 - s.lineWidth / 2) * t;
      const cx = pa.x + (pb.x - pa.x) * t;
      const cy = pa.y + (pb.y - pa.y) * t;
      const c = paint ?? (t < 0.5 ? ca : cb);
      ctx.out.push(
        `<line x1="${fmt(cx + nx * w)}" y1="${fmt(cy + ny * w)}" x2="${fmt(cx - nx * w)}" y2="${fmt(cy - ny * w)}" stroke="${c}" stroke-width="${fmt(s.lineWidth)}"/>`,
      );
    }
    return;
  }

  if (bond.order === 1) {
    // Where the line meets a bold bond at a bare vertex, it ends flat at the atom, so that the
    // bold band's mitred end forms the corner (one inner and one outer corner, no round cap
    // beside the band).
    // Only a true corner (the atom has just this line and the band) or a side edge of a ring
    // in perspective joins the band; at a branched atom the other lines stay plain lines, they
    // must never widen into pseudo-wedges (Leon 2026-12-11, spiro atom).
    const joins = (at: Atom) => meetsBold(ctx, at.id, bond.id) && (ctx.mol.bondsOf(at.id).length === 2 || !!perspectiveSide(ctx, bond));
    const jointA = !ba && joins(a);
    const jointB = !bb && joins(b);
    if (!jointA && !jointB) return line(ctx, pa, pb, ca, cb);
    const sh = (s.lineCap ?? 'round') === 'round' ? s.lineWidth / 2 : 0;
    if (ca !== cb) {
      line(ctx, pa, pb, ca, cb, s.lineWidth, '', 'butt');
      if (sh && !jointA) ctx.out.push(`<circle cx="${fmt(pa.x)}" cy="${fmt(pa.y)}" r="${fmt(sh)}" fill="${ca}"/>`);
      if (sh && !jointB) ctx.out.push(`<circle cx="${fmt(pb.x)}" cy="${fmt(pb.y)}" r="${fmt(sh)}" fill="${cb}"/>`);
    } else {
      // The line as a filled outline: at a joint end it reaches the bold band's outer corner
      // (mitre, or bevel at an acute joint), so line and band form one corner on each side.
      // In a ring drawn in perspective, the side edges running back from the bold front edge
      // are wedges: as wide as the band at the front, a normal line at the back. With round line
      // ends the outline is drawn narrower and stroked with round joins (rounded corners and ends).
      const taper = perspectiveSide(ctx, bond);
      const w = Math.max(s.boldWidth, s.lineWidth) / 2 - sh;
      const end = (p: Point, q: Point, joint: boolean, at: Atom): Point[] => {
        const h = joint && taper ? w : s.lineWidth / 2 - sh;
        const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        const m = { x: -(q.y - p.y) / l, y: (q.x - p.x) / l };
        const side = [{ x: p.x + m.x * h, y: p.y + m.y * h }, { x: p.x - m.x * h, y: p.y - m.y * h }];
        if (!joint) return side;
        const bold = ctx.mol.bondsOf(at.id).find((x) => x.id !== bond.id && boldBand(ctx, x))!;
        const other = ctx.mol.atom(bold.a === at.id ? bold.b : bold.a);
        const [c1, c2] = boldEnd(ctx, at, other, p, bold.id, w, sh);
        // Only the band's corner on this line's side belongs to its outline: the corner on the
        // far side is the band's joint with another bond, and would widen this line into a
        // wedge towards the band.
        const d = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
        const mine = [c1, c2].filter((c) => (c.x - p.x) * d.x + (c.y - p.y) * d.y > -s.lineWidth / 2);
        return [...side, ...(taper || !mine.length ? [c1, c2] : mine)];
      };
      ctx.out.push(filledOutline(convexHull([...end(pa, pb, jointA, a), ...end(pb, pa, jointB, b)]), ca, sh));
    }
    return;
  }

  // Bold double and triple bonds (Leon 2026-12-15): every line a filled band with the ends of a
  // bold single bond, the line on the bond axis cut along the adjacent bonds like one.
  const boldMulti = bond.stereo === 'bold' && bond.kind === 'covalent' && bond.order > 1;
  const seg = (p: Point, q: Point, axis = false): void => {
    if (!boldMulti) return line(ctx, p, q, ca, cb, lw);
    const sh = (s.lineCap ?? 'round') === 'round' ? s.lineWidth / 2 : 0;
    const w = lw / 2 - sh;
    let a1: Point, a2: Point, b1: Point, b2: Point;
    let am: Point | null = null;
    let bm: Point | null = null;
    if (axis) {
      [a1, a2, am] = boldEnd(ctx, a, b, p, ba ? null : bond.id, w, sh);
      [b2, b1, bm] = boldEnd(ctx, b, a, q, bb ? null : bond.id, w, sh);
    } else {
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const m = { x: (-(q.y - p.y) / l) * w, y: ((q.x - p.x) / l) * w };
      [a1, a2] = [{ x: p.x + m.x, y: p.y + m.y }, { x: p.x - m.x, y: p.y - m.y }];
      [b1, b2] = [{ x: q.x + m.x, y: q.y + m.y }, { x: q.x - m.x, y: q.y - m.y }];
    }
    const extra = (r: Point | null) => (r ? [r] : []);
    const poly = (pts: Point[], fill: string) => ctx.out.push(filledOutline(pts, fill, sh));
    if (ca === cb) poly([a1, b1, ...extra(bm), b2, a2, ...extra(am)], ca);
    else if (o.bondGradient) poly([a1, b1, ...extra(bm), b2, a2, ...extra(am)], gradientPaint(ctx, p, q, ca, cb));
    else {
      const mid = (u: Point, v: Point) => ({ x: (u.x + v.x) / 2, y: (u.y + v.y) / 2 });
      noteSplit(ctx, mid(a1, a2), mid(b1, b2));
      poly([a1, mid(a1, b1), mid(a2, b2), a2, ...extra(am)], ca);
      poly([mid(a1, b1), b1, ...extra(bm), b2, mid(a2, b2)], cb);
    }
  };

  if (bond.order === 3) {
    seg(pa, pb, true);
    for (const sign of [1, -1]) {
      const off = { x: nx * d * sign, y: ny * d * sign };
      // Parallel to the middle line, each end cut at its label.
      const p = clipAt({ x: pa0.x + off.x, y: pa0.y + off.y }, { x: pb0.x + off.x, y: pb0.y + off.y }, ba, pa0);
      const q = clipAt({ x: pb0.x + off.x, y: pb0.y + off.y }, { x: pa0.x + off.x, y: pa0.y + off.y }, bb, pb0);
      seg(p, q);
    }
    return;
  }

  // Double bond.
  let side = doubleBondSide(ctx, bond);
  // The inner line is shortened at unlabelled ends so that it stays inside the ring/angle and
  // keeps a small gap to the neighbouring bonds on its side (acute angles, e.g. cyclopropene).
  let trimA = 0;
  let trimB = 0;
  if (side !== 0) {
    const nIn = { x: nx * side, y: ny * side };
    trimA = ba ? 0 : innerTrim(ctx, bond, a, { x: ux, y: uy }, nIn, d);
    trimB = bb ? 0 : innerTrim(ctx, bond, b, { x: -ux, y: -uy }, nIn, d);
    // Too little left of the inner line: a centred double bond reads better.
    if (len - trimA - trimB < len * 0.3) side = 0;
  }
  if (side === 0) {
    for (const sign of [0.5, -0.5]) {
      const off = { x: nx * d * sign, y: ny * d * sign };
      const p = clipAt({ x: pa0.x + off.x, y: pa0.y + off.y }, { x: pb0.x + off.x, y: pb0.y + off.y }, ba, pa0);
      const q = clipAt({ x: pb0.x + off.x, y: pb0.y + off.y }, { x: pa0.x + off.x, y: pa0.y + off.y }, bb, pb0);
      seg(p, q);
    }
    return;
  }
  seg(pa, pb, true);
  const off = { x: nx * d * side, y: ny * d * side };
  let p = { x: pa0.x + off.x, y: pa0.y + off.y };
  let q = { x: pb0.x + off.x, y: pb0.y + off.y };
  p = ba ? clipAt(p, q, ba, pa0) : { x: p.x + ux * trimA, y: p.y + uy * trimA };
  q = bb ? clipAt(q, p, bb, pb0) : { x: q.x - ux * trimB, y: q.y - uy * trimB };
  seg(p, q);
}

/** Smallest gap between the inner line of a double bond and a neighbouring bond (pt, edge to edge). */
export function innerLineGap(s: DrawingStyle): number {
  return Math.max(s.lineWidth * 0.6, s.bondLength * 0.03);
}

/**
 * How far (pt) the inner line of a double bond is shortened at atom `at`: at least 0.9 × the
 * line spacing, and enough that its end keeps innerLineGap to every other bond at that atom on
 * the inner side. `u`: unit vector along the bond away from `at`; `nIn`: unit normal towards the
 * inner line; `d`: the line spacing.
 */
export function innerTrim(ctx: Ctx, bond: Bond, at: Atom, u: Point, nIn: Point, d: number): number {
  const s = ctx.o.style;
  const p0 = ctx.pos(at);
  let t = d * 0.9;
  for (const nb of ctx.mol.bondsOf(at.id)) {
    if (nb.id === bond.id) continue;
    const q = ctx.pos(ctx.mol.atom(nb.a === at.id ? nb.b : nb.a));
    const l = Math.hypot(q.x - p0.x, q.y - p0.y);
    if (l < 1e-6) continue;
    const v = { x: (q.x - p0.x) / l, y: (q.y - p0.y) / l };
    const sin = v.x * nIn.x + v.y * nIn.y;
    if (sin < 0.05) continue;
    const cos = v.x * u.x + v.y * u.y;
    // Half widths of both lines plus the gap; wide stereo bonds take more room.
    const wide = nb.stereo === 'bold' || nb.stereo === 'wedge' ? Math.max(s.boldWidth, s.lineWidth) / 2 : s.lineWidth / 2;
    const g = s.lineWidth / 2 + wide + innerLineGap(s);
    // Distance of the end point (t along u, d along nIn) from the neighbour's line: t·sin − d·cos.
    t = Math.max(t, (g + d * cos) / sin);
  }
  return t;
}

export function drawHaptic(ctx: Ctx, h: { metal: number; atoms: number[] }): void {
  const { mol, o } = ctx;
  const metal = mol.atom(h.metal);
  const c = mol.centroid(h.atoms);
  const pc = ctx.pos({ ...metal, x: c.x, y: c.y });
  const pm0 = ctx.pos(metal);
  const pm = clipAt(pm0, pc, ctx.boxes.get(metal.id) ?? null);
  // A closed ring drawn with single bonds only is shown as a delocalised π system.
  const ring = ctx.rings.find((r) => r.length === h.atoms.length && r.every((x) => h.atoms.includes(x)));
  const delocalised = !!ring && ring.every((id, i) => mol.bondBetween(id, ring[(i + 1) % ring.length])?.order === 1);
  const ellipse = delocalised ? ringEllipse(ring.map((id) => ctx.pos(mol.atom(id)))) : null;
  if (delocalised && (hapticMode(o) !== 'circle' || !ellipse)) {
    // Without the circle, a line to the ring centre would read as a bond to nothing:
    // dashed lines to every ring atom instead.
    const col = bondColor(ctx, metal);
    for (const id of ring) {
      const pa = ctx.pos(mol.atom(id));
      const from = clipAt(pm0, pa, ctx.boxes.get(metal.id) ?? null);
      const box = ctx.boxes.get(id) ?? null;
      dashedLine(ctx, from, box ? clipAt(pa, from, box) : pa, col, col);
    }
    return;
  }
  const col = bondColor(ctx, metal);
  // η2 to a bond (alkene, alkyne, CO2): the line ends just before the bond's nearest line, with
  // a gap like at a crossing, only a little smaller (as drawn in the Red Book).
  const pi = h.atoms.length === 2 ? mol.bondBetween(h.atoms[0], h.atoms[1]) : undefined;
  if (pi) {
    const s = o.style;
    const pa = ctx.pos(mol.atom(pi.a));
    const pb = ctx.pos(mol.atom(pi.b));
    const bl = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    const n = { x: -(pb.y - pa.y) / bl, y: (pb.x - pa.x) / bl };
    const d = s.bondSpacing * s.bondLength;
    const offsets =
      pi.order === 3 ? [-d, 0, d] : pi.order === 2 && !ctx.aroBonds.has(pi.id) ? (doubleBondSide(ctx, pi) === 0 ? [-d / 2, d / 2] : [0, d * doubleBondSide(ctx, pi)]) : [0];
    // Side of the bond the metal is on; the nearest drawn line on that side.
    const sm = Math.sign((pm.x - pc.x) * n.x + (pm.y - pc.y) * n.y) || 1;
    const edge = Math.max(...offsets.map((x) => x * sm));
    const wide = pi.stereo === 'bold' || pi.stereo === 'wedge' ? Math.max(s.boldWidth, s.lineWidth) / 2 : s.lineWidth / 2;
    const gap = crossClearance(s);
    const len = Math.hypot(pc.x - pm.x, pc.y - pm.y) || 1;
    const v = { x: (pc.x - pm.x) / len, y: (pc.y - pm.y) / len };
    const sin = Math.abs(v.x * n.x + v.y * n.y) || 1;
    const back = (edge + wide + gap + s.lineWidth / 2) / sin;
    if (len - back > s.lineWidth) line(ctx, pm, { x: pc.x - v.x * back, y: pc.y - v.y * back }, col, col);
    return;
  }
  // A ring in perspective: the η line passes behind the bold front edge, with a gap.
  const front = ring ? frontCrossing(ctx, ring, pm, pc) : null;
  if (front !== null) {
    const len = Math.hypot(pc.x - pm.x, pc.y - pm.y);
    const gap = (Math.max(o.style.boldWidth, o.style.lineWidth) / 2 + 2 * o.style.lineWidth) / len;
    const at = (t: number) => ({ x: pm.x + (pc.x - pm.x) * t, y: pm.y + (pc.y - pm.y) * t });
    if (front - gap > 0) line(ctx, pm, at(front - gap), col, col);
    if (front + gap < 1) line(ctx, at(front + gap), pc, col, col);
  } else line(ctx, pm, pc, col, col);
  if (hapticMode(o) === 'circle' && delocalised) {
    ctx.out.push(ellipseSvg(ellipse!, o.style.lineWidth));
  }
}

/** Where (0..1 along p -> q) the segment crosses a bold bond of `ring`, or null. */
export function frontCrossing(ctx: Ctx, ring: number[], p: Point, q: Point): number | null {
  const { mol } = ctx;
  let best: number | null = null;
  ring.forEach((id, i) => {
    const b = mol.bondBetween(id, ring[(i + 1) % ring.length]);
    if (b?.stereo !== 'bold') return;
    const a = ctx.pos(mol.atom(b.a));
    const c = ctx.pos(mol.atom(b.b));
    const d = { x: q.x - p.x, y: q.y - p.y };
    const e = { x: c.x - a.x, y: c.y - a.y };
    const den = d.x * e.y - d.y * e.x;
    if (Math.abs(den) < 1e-9) return;
    const t = ((a.x - p.x) * e.y - (a.y - p.y) * e.x) / den;
    const u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
  });
  return best;
}

/**
 * The two corners of a bold bond at atom `at` (end point p, other atom `to`): [left, right] of
 * the direction into the bond, mitred with the adjacent bond; plain square end without one.
 */
export function boldEnd(ctx: Ctx, at: Atom, to: Atom, p: Point, bondId: number | null, w: number, shrink = 0): [Point, Point, Point | null] {
  const p0 = ctx.pos(at);
  const q0 = ctx.pos(to);
  const l = Math.hypot(q0.x - p0.x, q0.y - p0.y) || 1;
  const u = { x: (q0.x - p0.x) / l, y: (q0.y - p0.y) / l };
  const n = { x: -u.y, y: u.x };
  const cross = (v: Point, d: Point) => v.x * d.y - v.y * d.x;
  // Neighbour directions with the half width of their line (bold neighbours are as wide as this band).
  const dirs: (Point & { half: number; wide: boolean; far: Point | null })[] = [];
  if (bondId !== null) {
    for (const nb of ctx.mol.bondsOf(at.id)) {
      if (nb.id === bondId) continue;
      const o = ctx.pos(ctx.mol.atom(nb.a === at.id ? nb.b : nb.a));
      const ld = Math.hypot(o.x - p0.x, o.y - p0.y) || 1;
      const d = { x: (o.x - p0.x) / ld, y: (o.y - p0.y) / ld };
      // A side edge of a perspective ring is a wedge, as wide as the band where they meet.
      const wide = boldBand(ctx, nb) || perspectiveSide(ctx, nb);
      const half = wide ? w : ctx.o.style.lineWidth / 2 - shrink;
      if (Math.abs(cross(u, d)) > 0.05) dirs.push({ ...d, half, wide, far: perspectiveSide(ctx, nb) ? o : null });
    }
  }
  // Another bold band at this atom: the two bands form the corner between themselves (one inner,
  // one outer corner), and the plain lines there only abut, they do not shape the band's end
  // (Leon 2026-12-11: two bold bonds of a three-membered ring at a branched atom).
  const bands = dirs.filter((d) => d.wide && !d.far);
  if (bands.length && bands.length < dirs.length) dirs.splice(0, dirs.length, ...bands);
  // Most acute neighbour on a side (largest u·d).
  type Dir = Point & { half: number; wide: boolean; far: Point | null };
  const closest = (list: Dir[]) => list.reduce<Dir | null>((best, d) => (!best || d.x * u.x + d.y * u.y > best.x * u.x + best.y * u.y ? d : best), null);
  // Mitre joint with the neighbouring line (half width h): the band's edge on a side meets the
  // facing edge of the neighbour on that side, or the far edge of the neighbour on the other
  // side, so the joint shows one inner and one outer corner like two normal bonds.
  // The outer corner can lie beyond where the neighbouring line ends; the outline then runs
  // along that line's outer edge from the atom to the corner (extra point).
  let extraPoint: Point | null = null;
  let ownSides = 0;
  const corner = (side: 1 | -1): Point => {
    const own = closest(dirs.filter((x) => Math.sign(cross(u, x)) === Math.sign(cross(u, n)) * side));
    const d = own ?? closest(dirs);
    if (own) ownSides++;
    let t = 0;
    if (d) {
      const h = d.half;
      const m = { x: -d.y, y: d.x };
      const facing = Math.sign(m.x * u.x + m.y * u.y) || 1;
      const tau = own ? facing : -facing;
      // Mitre limit on the outer corner: at an acute joint (a perspective ring seen from a
      // vertex) the mitre would stick out as a spike, so it is bevelled instead.
      // Against a wide neighbour (another band, a perspective wedge) the corner stays a mitre,
      // so it shows the same small rounding (or sharp corner) as every other joint.
      const wideNb = d.wide;
      const lim = (wideNb ? 6 : 4) * w;
      if (d.far) {
        // A perspective wedge narrows away from the joint: its edge runs from half the band's
        // width at the atom to half a line width at its far end.
        const hf = ctx.o.style.lineWidth / 2 - shrink;
        const e0 = { x: p.x + tau * m.x * h, y: p.y + tau * m.y * h };
        const fp = d.far;
        const E = { x: fp.x + tau * m.x * hf - e0.x, y: fp.y + tau * m.y * hf - e0.y };
        const b0 = { x: p.x + side * n.x * w, y: p.y + side * n.y * w };
        const den = cross(u, E);
        t = Math.abs(den) < 1e-9 ? 0 : cross({ x: e0.x - b0.x, y: e0.y - b0.y }, E) / den;
        t = Math.max(-lim, Math.min(lim, t));
      } else t = Math.max(-lim, Math.min(lim, (-tau * h - side * w * cross(n, d)) / cross(u, d)));
      if (!own && wideNb && !d.far && d.x * u.x + d.y * u.y > 0.2) {
        // Outer corner between two bands at an acute angle (a three-membered ring): a full
        // mitre would stick out as a spike, so both bands end in one common bevel from this
        // band's outer edge to the other band's outer edge at the atom.
        t = 0;
        const mo = { x: -d.y, y: d.x };
        const sg = mo.x * u.x + mo.y * u.y > 0 ? -1 : 1;
        extraPoint = { x: p.x + sg * mo.x * h, y: p.y + sg * mo.y * h };
      } else if (!own && !wideNb && d.x * u.x + d.y * u.y > 0.1) {
        const sg = Math.sign((m.x * n.x + m.y * n.y) * side) || 1;
        extraPoint = { x: p.x + sg * m.x * h, y: p.y + sg * m.y * h };
        t = 0;
      } else if (!own && t > 0) extraPoint = { x: p.x + tau * m.x * h, y: p.y + tau * m.y * h };
    }
    return { x: p.x + side * n.x * w + t * u.x, y: p.y + side * n.y * w + t * u.y };
  };
  const left = corner(1);
  const right = corner(-1);
  // Neighbours on both sides: the end reaches back to the atom centre, so the space between the
  // neighbouring lines is filled instead of leaving a white gap at the atom.
  if (ownSides === 2) extraPoint = { x: p.x, y: p.y };
  return [left, right, extraPoint];
}
