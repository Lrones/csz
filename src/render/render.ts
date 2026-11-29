import { implicitHydrogens, isOverValent } from '../model/chemistry';
import { abbreviation } from '../model/abbreviations';
import { elementColor, isMetal } from '../model/elements';
import type { Atom, Bond, Molecule, Point } from '../model/molecule';
import type { DrawingStyle } from './style';

export interface RenderOptions {
  style: DrawingStyle;
  colors: 'mono' | 'jmol';
  /** Draw coordination bonds as arrows (donor -> acceptor) or plain lines. */
  dativeArrows: boolean;
  /** CIP labels to print next to atoms / bonds. */
  atomCip?: Map<number, string>;
  bondCip?: Map<number, string>;
  /** Editor-only decorations (valence warnings). */
  editor?: boolean;
  /** Padding around the drawing in pt for exports. */
  padding?: number;
}

/** Label geometry in pt, relative to the atom position. */
export interface LabelBox {
  /** Half width / half height of the element symbol box (used to clip bonds). */
  hw: number;
  hh: number;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Approximate advance widths (fraction of font size) for Arial/Helvetica. */
function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) {
    if (/[A-Z]/.test(ch)) w += ch === 'I' ? 0.28 : ch === 'M' || ch === 'W' ? 0.83 : 0.68;
    else if (/[a-z]/.test(ch)) w += /[il]/.test(ch) ? 0.23 : ch === 'm' ? 0.83 : ch === 'r' ? 0.34 : 0.53;
    else if (/[0-9]/.test(ch)) w += 0.56;
    else w += 0.58;
  }
  return w * size;
}

export function hasLabel(mol: Molecule, atom: Atom): boolean {
  if (atom.el !== 'C' || atom.abbr) return true;
  if (atom.charge || atom.isotope || atom.hCount !== undefined) return true;
  return mol.bondsOf(atom.id).length === 0 && mol.hapticsOf(atom.id).length === 0;
}

export function labelBox(mol: Molecule, atom: Atom, style: DrawingStyle): LabelBox | null {
  if (!hasLabel(mol, atom)) return null;
  const fs = style.fontSize;
  const group = groupLabel(mol, atom, style);
  // Bonds end at the character of the attachment atom.
  if (group) return { hw: group.anchorW / 2 + style.margin, hh: fs * 0.36 + style.margin };
  return { hw: textWidth(atom.el, fs) / 2 + style.margin, hh: fs * 0.36 + style.margin };
}

interface Run {
  text: string;
  kind: 'normal' | 'sub' | 'italic';
  width: number;
}

/** Layout of a group abbreviation label (OMe, MeO2C, tBu...) in pt, relative to the atom. */
export interface GroupLabel {
  /** Label as written: the reversed form (MeO, MeO2C) when the bond comes from the right. */
  text: string;
  runs: Run[];
  /** x of the start of the text relative to the atom; the attachment character is centred on it. */
  startX: number;
  width: number;
  /** Width of the attachment character. */
  anchorW: number;
}

/**
 * Splits a label into runs: digits as subscripts (CO2Me, NMe2), the isomer prefixes of iPr,
 * sBu, tBu in italics (IUPAC GR-2.3), everything else upright.
 */
function labelRuns(text: string, fs: number): Run[] {
  const runs: Run[] = [];
  const sub = fs * 0.7;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const kind: Run['kind'] = /[0-9]/.test(ch) ? 'sub' : /[ist]/.test(ch) && /^(Pr|Bu)/.test(text.slice(i + 1)) ? 'italic' : 'normal';
    const width = textWidth(ch, kind === 'sub' ? sub : fs);
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) {
      last.text += ch;
      last.width += width;
    } else runs.push({ text: ch, kind, width });
  }
  return runs;
}

/** Whether the neighbours of an atom lie (on average) to its right. */
function bondsFromRight(mol: Molecule, atom: Atom): boolean {
  const neighbors = mol.neighbors(atom.id);
  return neighbors.length > 0 && neighbors.reduce((acc, n) => acc + (n.x - atom.x), 0) > 0.01;
}

export function groupLabel(mol: Molecule, atom: Atom, style: DrawingStyle): GroupLabel | null {
  const group = atom.abbr ? abbreviation(atom.abbr) : undefined;
  if (!group) return null;
  const fs = style.fontSize;
  const reversed = bondsFromRight(mol, atom);
  const text = reversed ? (group.reversed ?? group.label) : group.label;
  const runs = labelRuns(text, fs);
  const width = runs.reduce((acc, r) => acc + r.width, 0);
  // The attachment atom is the first character, or the last one when written reversed.
  const anchorChar = reversed ? text[text.length - 1] : text[0];
  const anchorW = textWidth(anchorChar, /[0-9]/.test(anchorChar) ? fs * 0.7 : fs);
  const startX = reversed ? -width + anchorW / 2 : -anchorW / 2;
  return { text, runs, startX, width, anchorW };
}

/** Shortens segment p->q so it starts outside the label box around p. */
function clipAt(p: Point, q: Point, box: LabelBox | null): Point {
  if (!box) return p;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const tx = dx === 0 ? Infinity : box.hw / Math.abs(dx);
  const ty = dy === 0 ? Infinity : box.hh / Math.abs(dy);
  const t = Math.min(tx, ty, 1);
  return { x: p.x + dx * t, y: p.y + dy * t };
}

function fmt(v: number): string {
  return (Math.round(v * 100) / 100).toString();
}

interface Ctx {
  mol: Molecule;
  o: RenderOptions;
  pos: (a: Atom) => Point;
  boxes: Map<number, LabelBox | null>;
  out: string[];
  rings: number[][];
}

function color(ctx: Ctx, atom: Atom): string {
  return elementColor(atom.el, ctx.o.colors);
}

/**
 * Colour of a bond half at `atom`. Bonds are black by default; with element colours an atom
 * can colour its bond halves (colorBonds), and a bond can override that (colored).
 */
function bondColor(ctx: Ctx, atom: Atom, bond?: Bond, other?: Atom): string {
  const mode = (x: Atom) => bond?.colored ?? x.colorBonds ?? 'no';
  const own = mode(atom);
  const theirs = other ? mode(other) : 'no';
  // A 'full' atom paints the whole bond; when both ends are 'full', a heteroatom wins over carbon.
  if (other && theirs === 'full' && (own !== 'full' || (atom.el === 'C' && other.el !== 'C'))) return color(ctx, other);
  return own !== 'no' ? color(ctx, atom) : '#000000';
}

/** Line from p to q; split into two colour halves when the end colours differ. */
function line(ctx: Ctx, p: Point, q: Point, cp: string, cq: string, width = ctx.o.style.lineWidth, dash = ''): void {
  const attrs = `stroke-width="${fmt(width)}" stroke-linecap="${dash ? 'butt' : 'round'}"${dash}`;
  if (cp === cq) {
    ctx.out.push(`<line x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}" stroke="${cp}" ${attrs}/>`);
    return;
  }
  const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  ctx.out.push(`<line x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(m.x)}" y2="${fmt(m.y)}" stroke="${cp}" ${attrs}/>`);
  ctx.out.push(`<line x1="${fmt(m.x)}" y1="${fmt(m.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}" stroke="${cq}" ${attrs}/>`);
}

function ringFor(ctx: Ctx, bond: Bond): number[] | undefined {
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
function doubleBondSide(ctx: Ctx, bond: Bond): number {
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
  // Terminal heteroatom (C=O) or both ends branched symmetrically: centre the bond.
  if ((degA === 1 && hasLabel(mol, a)) || (degB === 1 && hasLabel(mol, b))) return 0;
  if (degA === 1 && degB === 1) return 0;
  if (degA === 3 || degB === 3) {
    if ((degA === 3 && degB !== 2) || (degB === 3 && degA !== 2)) return 0;
  }
  let side = 0;
  for (const n of others) {
    const pn = ctx.pos(n);
    side += Math.sign((pn.x - pa.x) * nx + (pn.y - pa.y) * ny);
  }
  return side >= 0 ? 1 : -1;
}

function drawBond(ctx: Ctx, bond: Bond): void {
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
  const ca = bondColor(ctx, a, bond, b);
  const cb = bondColor(ctx, b, bond, a);
  const len = Math.hypot(pb0.x - pa0.x, pb0.y - pa0.y) || 1;
  const ux = (pb0.x - pa0.x) / len;
  const uy = (pb0.y - pa0.y) / len;
  const nx = -uy;
  const ny = ux;
  const d = s.bondSpacing * s.bondLength;

  if (bond.kind === 'dashed' || bond.kind === 'dotted') {
    // Dashes start and end with a full dash; dots are round dots of line width.
    const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (bond.kind === 'dashed') {
      // At least two dashes, even on a short bond between two labels.
      const dashLen = Math.min(s.lineWidth * 4, l / 2.7);
      const n = Math.max(2, Math.round((l + dashLen * 0.7) / (dashLen * 1.7)));
      const gap = (l - n * dashLen) / (n - 1);
      return line(ctx, pa, pb, ca, cb, s.lineWidth, ` stroke-dasharray="${fmt(dashLen)} ${fmt(Math.max(gap, 0.1))}"`);
    }
    const n = Math.max(2, Math.round(l / (s.lineWidth * 3)));
    const step = l / n;
    return void ctx.out.push(
      `<line x1="${fmt(pa.x)}" y1="${fmt(pa.y)}" x2="${fmt(pb.x)}" y2="${fmt(pb.y)}" stroke="${ca}" stroke-width="${fmt(s.lineWidth * 1.3)}" stroke-linecap="round" stroke-dasharray="0 ${fmt(step)}"/>`,
    );
  }

  if (bond.kind === 'dative') {
    if (!o.dativeArrows) return line(ctx, pa, pb, ca, cb);
    const head = Math.max(3.2 * s.lineWidth, s.bondLength * 0.2);
    const hw = head * 0.38;
    const base = { x: pb.x - ux * head, y: pb.y - uy * head };
    line(ctx, pa, { x: base.x + ux * 0.3, y: base.y + uy * 0.3 }, ca, ca);
    ctx.out.push(
      `<path d="M${fmt(pb.x)} ${fmt(pb.y)} L${fmt(base.x + nx * hw)} ${fmt(base.y + ny * hw)} ` +
        `L${fmt(base.x + ux * head * 0.25)} ${fmt(base.y + uy * head * 0.25)} L${fmt(base.x - nx * hw)} ${fmt(base.y - ny * hw)} Z" fill="${ca}"/>`,
    );
    return;
  }

  if (bond.stereo === 'bold' && bond.order === 1) {
    // Bold bond: a thick line of the bold width, square ends so it meets ring bonds cleanly.
    return line(ctx, pa, pb, ca, cb, Math.max(s.boldWidth, s.lineWidth));
  }

  if (bond.stereo === 'wedge' && bond.order === 1) {
    // The narrow end is exactly as wide as a normal line, never thinner; the wide end is the bold width.
    const w0 = s.lineWidth / 2;
    const w1 = Math.max(s.boldWidth, s.lineWidth) / 2;
    ctx.out.push(
      `<path d="M${fmt(pa.x + nx * w0)} ${fmt(pa.y + ny * w0)} L${fmt(pb.x + nx * w1)} ${fmt(pb.y + ny * w1)} ` +
        `L${fmt(pb.x - nx * w1)} ${fmt(pb.y - ny * w1)} L${fmt(pa.x - nx * w0)} ${fmt(pa.y - ny * w0)} Z" fill="${ca}"/>`,
    );
    return;
  }
  if (bond.stereo === 'hash' && bond.order === 1) {
    const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const n = Math.max(2, Math.round(l / s.hashSpacing));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      // Hash lines grow from the normal line width (never thinner) to the bold width.
      const w = s.lineWidth / 2 + (Math.max(s.boldWidth, s.lineWidth) / 2 - s.lineWidth / 2) * t;
      const cx = pa.x + (pb.x - pa.x) * t;
      const cy = pa.y + (pb.y - pa.y) * t;
      const c = t < 0.5 ? ca : cb;
      ctx.out.push(
        `<line x1="${fmt(cx + nx * w)}" y1="${fmt(cy + ny * w)}" x2="${fmt(cx - nx * w)}" y2="${fmt(cy - ny * w)}" stroke="${c}" stroke-width="${fmt(s.lineWidth)}"/>`,
      );
    }
    return;
  }

  if (bond.order === 1) return line(ctx, pa, pb, ca, cb);

  if (bond.order === 3) {
    line(ctx, pa, pb, ca, cb);
    for (const sign of [1, -1]) {
      const off = { x: nx * d * sign, y: ny * d * sign };
      const p = clipAt({ x: pa0.x + off.x, y: pa0.y + off.y }, pb0, ba);
      const q = clipAt({ x: pb0.x + off.x, y: pb0.y + off.y }, pa0, bb);
      line(ctx, p, q, ca, cb);
    }
    return;
  }

  // Double bond.
  const side = doubleBondSide(ctx, bond);
  if (side === 0) {
    for (const sign of [0.5, -0.5]) {
      const off = { x: nx * d * sign, y: ny * d * sign };
      const p = clipAt({ x: pa0.x + off.x, y: pa0.y + off.y }, { x: pb0.x + off.x, y: pb0.y + off.y }, ba);
      const q = clipAt({ x: pb0.x + off.x, y: pb0.y + off.y }, { x: pa0.x + off.x, y: pa0.y + off.y }, bb);
      line(ctx, p, q, ca, cb);
    }
    return;
  }
  line(ctx, pa, pb, ca, cb);
  const off = { x: nx * d * side, y: ny * d * side };
  // The inner line is shortened at unlabelled ends so that it stays inside the ring/angle.
  const trim = d * 0.9;
  let p = { x: pa0.x + off.x, y: pa0.y + off.y };
  let q = { x: pb0.x + off.x, y: pb0.y + off.y };
  p = ba ? clipAt(p, q, ba) : { x: p.x + ux * trim, y: p.y + uy * trim };
  q = bb ? clipAt(q, p, bb) : { x: q.x - ux * trim, y: q.y - uy * trim };
  line(ctx, p, q, ca, cb);
}

function drawHaptic(ctx: Ctx, h: { metal: number; atoms: number[] }): void {
  const { mol, o } = ctx;
  const metal = mol.atom(h.metal);
  const c = mol.centroid(h.atoms);
  const pc = ctx.pos({ ...metal, x: c.x, y: c.y });
  const pm0 = ctx.pos(metal);
  const pm = clipAt(pm0, pc, ctx.boxes.get(metal.id) ?? null);
  line(ctx, pm, pc, bondColor(ctx, metal), bondColor(ctx, metal));
  // A closed ring drawn with single bonds only is shown as a delocalised π system.
  const ring = ctx.rings.find((r) => r.length === h.atoms.length && r.every((x) => h.atoms.includes(x)));
  if (ring && ring.every((id, i) => mol.bondBetween(id, ring[(i + 1) % ring.length])?.order === 1)) {
    const r = Math.min(...ring.map((id) => Math.hypot(ctx.pos(mol.atom(id)).x - pc.x, ctx.pos(mol.atom(id)).y - pc.y)));
    const inner = r * Math.cos(Math.PI / ring.length) * 0.62;
    ctx.out.push(
      `<circle cx="${fmt(pc.x)}" cy="${fmt(pc.y)}" r="${fmt(inner)}" fill="none" stroke="#000" stroke-width="${fmt(o.style.lineWidth)}"/>`,
    );
  }
}

function chargeText(charge: number): string {
  if (!charge) return '';
  const n = Math.abs(charge);
  return (n > 1 ? String(n) : '') + (charge > 0 ? '+' : '−');
}

function drawGroupLabel(ctx: Ctx, atom: Atom, g: GroupLabel): void {
  const s = ctx.o.style;
  const fs = s.fontSize;
  const p = ctx.pos(atom);
  const col = color(ctx, atom);
  let dy = 0;
  const spans = g.runs.map((r) => {
    const shift = (r.kind === 'sub' ? fs * 0.22 : 0) - dy;
    dy += shift;
    const attrs = [
      shift ? `dy="${fmt(shift)}"` : '',
      r.kind === 'sub' ? `font-size="${fmt(fs * 0.7)}"` : '',
      r.kind === 'italic' ? 'font-style="italic"' : '',
    ].filter(Boolean);
    return `<tspan${attrs.length ? ' ' + attrs.join(' ') : ''}>${esc(r.text)}</tspan>`;
  });
  ctx.out.push(
    `<text x="${fmt(p.x + g.startX)}" y="${fmt(p.y + fs * 0.36)}" font-size="${fmt(fs)}" font-family="${s.fontFamily}" fill="${col}" data-abbr="${esc(atom.abbr!)}">${spans.join('')}</text>`,
  );
  if (ctx.o.editor && isOverValent(ctx.mol, atom)) {
    ctx.out.push(
      `<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="${fmt(fs * 0.75)}" fill="none" stroke="#d00" stroke-width="${fmt(s.lineWidth)}" stroke-dasharray="1 1"/>`,
    );
  }
}

function drawLabel(ctx: Ctx, atom: Atom): void {
  const { mol, o } = ctx;
  const s = o.style;
  const fs = s.fontSize;
  const p = ctx.pos(atom);
  const group = groupLabel(mol, atom, s);
  if (group) return drawGroupLabel(ctx, atom, group);
  const col = color(ctx, atom);
  const h = isMetal(atom.el) ? 0 : implicitHydrogens(mol, atom);
  const neighbors = mol.neighbors(atom.id);
  let hLeft: boolean;
  if (neighbors.length === 0 && mol.hapticsOf(atom.id).length === 0) {
    hLeft = ['O', 'S', 'Se', 'Te', 'F', 'Cl', 'Br', 'I'].includes(atom.el);
  } else {
    const mx = neighbors.reduce((acc, n) => acc + (ctx.pos(n).x - p.x), 0);
    hLeft = mx > 0.01 && neighbors.length > 0;
  }
  const base = p.y + fs * 0.36;
  const sub = fs * 0.7;
  const elW = textWidth(atom.el, fs);
  const font = `font-family="${s.fontFamily}"`;
  const parts: string[] = [];
  // Element symbol, centred on the atom.
  parts.push(`<text x="${fmt(p.x)}" y="${fmt(base)}" text-anchor="middle" font-size="${fmt(fs)}" ${font} fill="${col}">${esc(atom.el)}</text>`);
  let right = p.x + elW / 2;
  let left = p.x - elW / 2;
  if (h > 0) {
    const hText = `<tspan>H</tspan>${h > 1 ? `<tspan font-size="${fmt(sub)}" dy="${fmt(fs * 0.22)}">${h}</tspan>` : ''}`;
    const hW = textWidth('H', fs) + (h > 1 ? textWidth(String(h), sub) : 0);
    if (hLeft) {
      parts.push(`<text x="${fmt(left - hW)}" y="${fmt(base)}" font-size="${fmt(fs)}" ${font} fill="${col}">${hText}</text>`);
      left -= hW;
    } else {
      parts.push(`<text x="${fmt(right)}" y="${fmt(base)}" font-size="${fmt(fs)}" ${font} fill="${col}">${hText}</text>`);
      right += hW;
    }
  }
  const sup = (txt: string, x: number, anchor: 'start' | 'end') =>
    `<text x="${fmt(x)}" y="${fmt(base - fs * 0.45)}" text-anchor="${anchor}" font-size="${fmt(sub)}" ${font} fill="${col}">${esc(txt)}</text>`;
  if (atom.charge) {
    // Charge sits at the upper right of the symbol (after H when H is on the right).
    parts.push(sup(chargeText(atom.charge), hLeft ? p.x + elW / 2 + fs * 0.03 : right + fs * 0.03, 'start'));
  }
  if (atom.isotope) parts.push(sup(String(atom.isotope), p.x - elW / 2 - fs * 0.03, 'end'));
  ctx.out.push(...parts);
  void left;
  if (o.editor && isOverValent(mol, atom)) {
    ctx.out.push(
      `<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="${fmt(fs * 0.75)}" fill="none" stroke="#d00" stroke-width="${fmt(s.lineWidth)}" stroke-dasharray="1 1"/>`,
    );
  }
}

function drawAnnotations(ctx: Ctx): void {
  const { mol, o } = ctx;
  const s = o.style;
  const small = s.fontSize * 0.75;
  const font = `font-family="${s.fontFamily}"`;
  for (const atom of mol.atoms.values()) {
    const p = ctx.pos(atom);
    // Point away from the bonds.
    let vx = 0;
    let vy = 0;
    for (const n of mol.neighbors(atom.id)) {
      const q = ctx.pos(n);
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      vx -= (q.x - p.x) / l;
      vy -= (q.y - p.y) / l;
    }
    const l = Math.hypot(vx, vy);
    const dir = l < 0.3 ? { x: 0.7, y: -0.7 } : { x: vx / l, y: vy / l };
    const r = s.fontSize * 0.95;
    const cip = o.atomCip?.get(atom.id);
    if (cip) {
      ctx.out.push(
        `<text x="${fmt(p.x + dir.x * r)}" y="${fmt(p.y + dir.y * r + small * 0.35)}" text-anchor="middle" font-size="${fmt(small)}" ${font} fill="#555">(<tspan font-style="italic">${esc(cip)}</tspan>)</text>`,
      );
    }
    if (atom.partial) {
      ctx.out.push(
        `<text x="${fmt(p.x + s.fontSize * 0.55)}" y="${fmt(p.y - s.fontSize * 0.6)}" font-size="${fmt(small)}" ${font} fill="${color(ctx, atom)}">${esc(atom.partial)}</text>`,
      );
    }
  }
  for (const bond of mol.bonds.values()) {
    const cip = o.bondCip?.get(bond.id);
    if (!cip) continue;
    const pa = ctx.pos(mol.atom(bond.a));
    const pb = ctx.pos(mol.atom(bond.b));
    const side = doubleBondSide(ctx, bond) || 1;
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    const nx = (-(pb.y - pa.y) / len) * -side;
    const ny = ((pb.x - pa.x) / len) * -side;
    const m = { x: (pa.x + pb.x) / 2 + nx * s.fontSize * 0.8, y: (pa.y + pb.y) / 2 + ny * s.fontSize * 0.8 };
    ctx.out.push(
      `<text x="${fmt(m.x)}" y="${fmt(m.y + small * 0.35)}" text-anchor="middle" font-size="${fmt(small)}" ${font} fill="#555">(<tspan font-style="italic">${esc(cip)}</tspan>)</text>`,
    );
  }
}

/** Renders the molecule body (no <svg> wrapper) in pt coordinates: model (x, y) -> (x, y) * bondLength. */
export function renderBody(mol: Molecule, o: RenderOptions): string {
  const k = o.style.bondLength;
  const boxes = new Map<number, LabelBox | null>();
  for (const a of mol.atoms.values()) boxes.set(a.id, labelBox(mol, a, o.style));
  const ctx: Ctx = { mol, o, pos: (a) => ({ x: a.x * k, y: a.y * k }), boxes, out: [], rings: mol.rings() };
  for (const h of mol.haptics.values()) drawHaptic(ctx, h);
  for (const b of mol.bonds.values()) drawBond(ctx, b);
  for (const a of mol.atoms.values()) if (boxes.get(a.id)) drawLabel(ctx, a);
  drawAnnotations(ctx);
  return ctx.out.join('\n');
}

/** Bounding box of the drawing in pt. */
export function bounds(mol: Molecule, style: DrawingStyle): { x: number; y: number; w: number; h: number } {
  if (mol.atoms.size === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const a of mol.atoms.values()) {
    const x = a.x * style.bondLength;
    const y = a.y * style.bondLength;
    const pad = hasLabel(mol, a) ? style.fontSize * 1.6 : style.lineWidth * 2;
    const g = groupLabel(mol, a, style);
    minX = Math.min(minX, x - pad + (g ? Math.min(0, g.startX) : 0));
    maxX = Math.max(maxX, x + pad + (g ? Math.max(0, g.startX + g.width) : 0));
    minY = Math.min(minY, y - pad);
    maxY = Math.max(maxY, y + pad);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Stand-alone SVG document, sized in pt, ready for export. */
export function renderSvgDocument(mol: Molecule, o: RenderOptions, metadata?: string): string {
  const pad = o.padding ?? 4;
  const b = bounds(mol, o.style);
  const vb = `${fmt(b.x - pad)} ${fmt(b.y - pad)} ${fmt(b.w + 2 * pad)} ${fmt(b.h + 2 * pad)}`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(b.w + 2 * pad)}pt" height="${fmt(b.h + 2 * pad)}pt" viewBox="${vb}">`,
    metadata ?? '',
    renderBody(mol, { ...o, editor: false }),
    '</svg>',
    '',
  ].join('\n');
}

/** Effective placement of a double bond's second line (1, 0 or -1, see Bond.position). */
export function doubleBondPlacement(mol: Molecule, bond: Bond): number {
  const ctx: Ctx = { mol, o: {} as RenderOptions, pos: (a) => ({ x: a.x, y: a.y }), boxes: new Map(), out: [], rings: mol.rings() };
  return doubleBondSide(ctx, bond);
}
