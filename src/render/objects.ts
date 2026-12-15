/** Highlights, brackets, text boxes and the charges of complex ions. */
import { chargeKind } from '../model/chemistry';
import { textSegs } from '../model/label-parser';
import type { Bracket, Molecule, Point, TextBox } from '../model/molecule';
import { measureText } from './fonts';
import type { DrawingStyle } from './style';
import { esc, fmt, type Ctx } from './state';
import { layoutSegs } from './group-labels';
import { segTspans } from './atoms';

/** Highlighter band of the given width along a bond (from atom to atom, round ends). */
export function bondHighlightSvg(p: Point, q: Point, color: string, width: number): string {
  const stroke = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#fff176';
  return `<line x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}" stroke="${stroke}" stroke-width="${fmt(width)}" stroke-linecap="round"/>`;
}

/**
 * Highlighter behind a label, under the bonds: a circle around a short label (one symbol),
 * a box with clearly rounded corners around a wider one.
 */
export function highlightSvg(e: { x1: number; y1: number; x2: number; y2: number }, color: string, fs: number, padding = fs * 0.18): string {
  const fill = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#fff176';
  const pad = padding;
  const w = e.x2 - e.x1 + 2 * pad;
  const h = e.y2 - e.y1 + 2 * pad;
  if (w <= h * 1.25) {
    const cx = (e.x1 + e.x2) / 2;
    const cy = (e.y1 + e.y2) / 2;
    return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(Math.max(w, h) / 2)}" fill="${fill}"/>`;
  }
  const r = Math.min(h / 2, fs * 0.45);
  return `<rect x="${fmt(e.x1 - pad)}" y="${fmt(e.y1 - pad)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" fill="${fill}"/>`;
}

/**
 * A pair of brackets: square (ions, complexes), round (repeating units) or curly, hooks pointing
 * inwards; superscript text (charge) at the top right, subscript text (n) at the bottom right.
 */
export function bracketSvg(b: Bracket, style: DrawingStyle, color = '#000', mol?: Molecule): string {
  const k = style.bondLength;
  const [x1, y1, x2, y2] = [b.x1 * k, b.y1 * k, b.x2 * k, b.y2 * k];
  const h = Math.min((y2 - y1) * 0.12, k * 0.22, (x2 - x1) / 4);
  const lw = style.lineWidth;
  const attrs = `fill="none" stroke="${color}" stroke-width="${fmt(lw)}" stroke-linecap="round" stroke-linejoin="round"`;
  const ym = (y1 + y2) / 2;
  const q = Math.min(h, (y2 - y1) / 4);
  const side = (x: number, dir: number) =>
    b.kind === 'curly'
      ? `M${fmt(x + dir * h)} ${fmt(y1)} Q${fmt(x)} ${fmt(y1)} ${fmt(x)} ${fmt(y1 + q)} L${fmt(x)} ${fmt(ym - q)} Q${fmt(x)} ${fmt(ym)} ${fmt(x - dir * h)} ${fmt(ym)} Q${fmt(x)} ${fmt(ym)} ${fmt(x)} ${fmt(ym + q)} L${fmt(x)} ${fmt(y2 - q)} Q${fmt(x)} ${fmt(y2)} ${fmt(x + dir * h)} ${fmt(y2)}`
      : b.kind === 'round'
      ? `M${fmt(x + dir * h)} ${fmt(y1)} C${fmt(x - dir * h * 0.25)} ${fmt(y1 + (y2 - y1) * 0.22)} ${fmt(x - dir * h * 0.25)} ${fmt(y2 - (y2 - y1) * 0.22)} ${fmt(x + dir * h)} ${fmt(y2)}`
      : `M${fmt(x + dir * h)} ${fmt(y1)} L${fmt(x)} ${fmt(y1)} L${fmt(x)} ${fmt(y2)} L${fmt(x + dir * h)} ${fmt(y2)}`;
  const out = [`<path d="${side(x1, 1)} ${side(x2, -1)}" ${attrs}/>`];
  const small = style.fontSize * 0.8;
  const font = `font-family="${style.fontFamily}"`;
  const text = (t: string, y: number) => {
    const g = layoutSegs(textSegs(t), small);
    return `<text x="${fmt(x2 + lw * 2)}" y="${fmt(y)}" font-size="${fmt(small)}" ${font} fill="${color}">${segTspans(g.runs, small)}</text>`;
  };
  const sup = bracketSup(b, mol);
  if (sup) out.push(text(sup, y1 + small * 0.55));
  if (b.sub) out.push(text(b.sub, y2 + small * 0.45));
  return out.join('');
}

/** Line height of text boxes, as a multiple of the font size. */
export const TEXT_LINE = 1.25;

/** Width of a compound number (bold) in pt. */
export function numberWidth(t: TextBox, style: DrawingStyle): number {
  return Math.max(style.fontSize * 0.3, measureText(style.fontFamily, t.text, style.fontSize, false, true));
}

/** Extent of a text box in pt (top left corner, width, height). */
export function textBoxExtent(t: TextBox, style: DrawingStyle): { x1: number; y1: number; x2: number; y2: number } {
  const fs = style.fontSize;
  if (t.kind === 'number') {
    const w = numberWidth(t, style);
    const cx = t.x * style.bondLength;
    const y1 = t.y * style.bondLength;
    return { x1: cx - w / 2, y1, x2: cx + w / 2, y2: y1 + fs * TEXT_LINE };
  }
  const lines = t.text.split('\n');
  const w = Math.max(fs * 0.3, ...lines.map((l) => layoutSegs(textSegs(l), fs).width));
  const x1 = t.x * style.bondLength;
  const y1 = t.y * style.bondLength;
  return { x1, y1, x2: x1 + w, y2: y1 + lines.length * fs * TEXT_LINE };
}

/** A free text box: one <text> per line, label markup for sub- and superscripts. A compound number: bold, centred. */
export function textBoxSvg(t: TextBox, style: DrawingStyle, color = '#000'): string {
  const fs = style.fontSize;
  const x = t.x * style.bondLength;
  const y = t.y * style.bondLength;
  if (t.kind === 'number')
    return `<text class="compound-number" x="${fmt(x)}" y="${fmt(y + fs * 0.95)}" font-size="${fmt(fs)}" font-family="${style.fontFamily}" font-weight="bold" text-anchor="middle" fill="${color}">${esc(t.text)}</text>`;
  return t.text
    .split('\n')
    .map((line, i) => {
      if (!line) return '';
      const g = layoutSegs(textSegs(line), fs);
      return `<text x="${fmt(x)}" y="${fmt(y + fs * (i * TEXT_LINE + 0.95))}" font-size="${fmt(fs)}" font-family="${style.fontFamily}" fill="${color}" xml:space="preserve">${segTspans(g.runs, fs)}</text>`;
    })
    .join('');
}

export function drawBracket(ctx: Ctx, b: Bracket): void {
  ctx.out.push(bracketSvg(b, ctx.o.style, '#000', ctx.mol));
}

/** Charge text such as "3+", "2−", "+" (IUPAC: number before the sign, no circle for ions). */
export function ionChargeText(charge: number): string {
  if (!charge) return '';
  return (Math.abs(charge) > 1 ? String(Math.abs(charge)) : '') + (charge > 0 ? '+' : '−');
}

/**
 * Net ionic charge of the atoms inside a square bracket (formal charges, drawn circled, stay
 * on their atoms): [Co(NH3)6]3+ rather than Co3+ inside the bracket. 0 for other brackets.
 */
export function bracketIonCharge(mol: Molecule, b: Bracket): number {
  if (b.kind !== 'square') return 0;
  let q = 0;
  for (const id of mol.atomsInBracket(b)) {
    const a = mol.atom(id);
    if (a.charge && chargeKind(mol, a) === 'ionic') q += a.charge;
  }
  return q;
}

/**
 * Atoms whose charge the bracket shows: the ionic charges inside, when the bracket's
 * superscript is automatic (empty) or the same charge typed by hand.
 */
export function bracketChargeAtoms(mol: Molecule, b: Bracket): number[] {
  const q = bracketIonCharge(mol, b);
  if (!q) return [];
  if (b.sup && b.sup.replace(/-/g, '−').replace(/[\^{}]/g, '') !== ionChargeText(q)) return [];
  return mol.atomsInBracket(b).filter((id) => {
    const a = mol.atom(id);
    return a.charge && chargeKind(mol, a) === 'ionic';
  });
}

/** What the bracket writes at its top right: the typed superscript, or the complex's charge. */
export function bracketSup(b: Bracket, mol?: Molecule): string | undefined {
  if (b.sup) return b.sup;
  return mol ? ionChargeText(bracketIonCharge(mol, b)) || undefined : undefined;
}

/**
 * Charge-separated view of η5-cyclopentadienyl complexes: each Cp ring (five C, single bonds
 * only) becomes a cyclopentadienide with two localised double bonds, its metal gets +1 per
 * ring. Returns null when there is no such ring. The ring centres carry the "−".
 */
export function chargeSeparated(mol: Molecule): { mol: Molecule; centres: Point[] } | null {
  const rings = mol.rings();
  const cp: { metal: number; id: number; ring: number[] }[] = [];
  for (const h of mol.haptics.values()) {
    if (h.atoms.length !== 5 || !h.atoms.every((id) => mol.atom(id).el === 'C' && !mol.atom(id).charge)) continue;
    const ring = rings.find((r) => r.length === 5 && r.every((x) => h.atoms.includes(x)));
    if (ring && ring.every((id, i) => mol.bondBetween(id, ring[(i + 1) % 5])?.order === 1)) cp.push({ metal: h.metal, id: h.id, ring });
  }
  if (!cp.length) return null;
  const out = mol.clone();
  const centres: Point[] = [];
  for (const { metal, id, ring } of cp) {
    centres.push(mol.centroid(ring));
    // The ring atom farthest from the metal keeps single bonds; the two double bonds sit
    // on the metal side, symmetric.
    const m = mol.atom(metal);
    const far = ring.reduce((a, b) => (dist(mol.atom(b), m) > dist(mol.atom(a), m) ? b : a));
    const i = ring.indexOf(far);
    const r = [...ring.slice(i + 1), ...ring.slice(0, i + 1)];
    out.haptics.delete(id);
    out.bondBetween(r[0], r[1])!.order = 2;
    out.bondBetween(r[2], r[3])!.order = 2;
    out.atom(metal).charge = (out.atom(metal).charge ?? 0) + 1;
  }
  return { mol: out, centres };
}

export function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
