import { builtinFont, DRAWN_SIGNS, fontFaces, glyphOf } from './fonts';

/**
 * Turns the text of a rendered CSZ drawing into outlines (filled paths) drawn with the built-in
 * fonts, so an exported SVG looks the same in every program and on every device, whatever fonts
 * are installed there. Works on the SVG that render.ts writes: <text> elements with x, y,
 * font-size, font-family, fill and text-anchor, holding plain text and <tspan>s with dy,
 * font-size, font-style and fill. The drawing data embedded as metadata is left as it is.
 */

interface Run {
  text: string;
  size: number;
  dy: number;
  italic: boolean;
  bold: boolean;
  fill: string;
}

const attr = (tag: string, name: string): string | undefined => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1];

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return v !== undefined && Number.isFinite(n) ? n : d;
};

const fmt = (n: number) => String(Math.round(n * 100) / 100);

function runsOf(open: string, body: string): Run[] {
  const size = num(attr(open, 'font-size'), 10);
  const italic = attr(open, 'font-style') === 'italic';
  const isBold = (w: string | undefined) => w === 'bold' || Number(w) >= 600;
  const bold = isBold(attr(open, 'font-weight'));
  const fill = attr(open, 'fill') ?? '#000';
  const runs: Run[] = [];
  const re = /<tspan([^>]*)>([\s\S]*?)<\/tspan>|([^<]+)/g;
  for (let m; (m = re.exec(body)); ) {
    if (m[3] !== undefined) {
      runs.push({ text: unescape(m[3]), size, dy: 0, italic, bold, fill });
      continue;
    }
    const t = m[1];
    runs.push({
      text: unescape(m[2].replace(/<[^>]*>/g, '')),
      size: num(attr(t, 'font-size'), size),
      dy: num(attr(t, 'dy'), 0),
      italic: (attr(t, 'font-style') ?? (italic ? 'italic' : 'normal')) === 'italic',
      bold: attr(t, 'font-weight') !== undefined ? isBold(attr(t, 'font-weight')) : bold,
      fill: attr(t, 'fill') ?? fill,
    });
  }
  return runs;
}

/** Text holding signs that CSZ draws itself; outlined on screen too, so it looks as exported. */
export const HAS_DRAWN_SIGN = new RegExp(`[${Object.keys(DRAWN_SIGNS).join('')}]`);

/** Characters left out of an outlined SVG because no built-in font has them. */
export function missingGlyphs(svg: string): string {
  const out = new Set<string>();
  for (const m of svg.matchAll(/data-missing-glyphs="([^"]*)"/g)) for (const ch of unescape(m[1])) out.add(ch);
  return [...out].join('');
}

/** Circled plus and minus (charges in the "⊕ ⊖" style), which the built-in fonts lack. */
function circled(ch: string, x: number, y: number, size: number): string {
  const r = size * 0.3;
  const cx = x + size * 0.36;
  const cy = y - size * 0.33;
  const w = size * 0.06;
  const ring = `M${fmt(cx - r)} ${fmt(cy)}a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(2 * r)} 0a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-2 * r)} 0Z` +
    `M${fmt(cx - r + w)} ${fmt(cy)}a${fmt(r - w)} ${fmt(r - w)} 0 1 1 ${fmt(2 * (r - w))} 0a${fmt(r - w)} ${fmt(r - w)} 0 1 1 ${fmt(-2 * (r - w))} 0Z`;
  const a = r * 0.6;
  const h = `M${fmt(cx - a)} ${fmt(cy - w / 2)}h${fmt(2 * a)}v${fmt(w)}h${fmt(-2 * a)}Z`;
  const v = ch === '⊕' ? `M${fmt(cx - w / 2)} ${fmt(cy - a)}h${fmt(w)}v${fmt(2 * a)}h${fmt(-w)}Z` : '';
  return ring + h + v;
}

const rect = (x: number, y: number, w: number, h: number) => `M${fmt(x)} ${fmt(y)}h${fmt(w)}v${fmt(h)}h${fmt(-w)}Z`;

/** Horizontal arrows: full heads (→ ← ↔) or half heads (harpoons of ⇌), on the maths axis. */
function arrow(x0: number, x1: number, y: number, size: number, right: 'full' | 'up' | 'down' | null, left: 'full' | 'up' | 'down' | null): string {
  const t = size * 0.06;
  const hl = size * 0.26;
  const hw = size * 0.16;
  let d = rect(x0 + (left ? hl * 0.6 : 0), y - t / 2, x1 - x0 - (left ? hl * 0.6 : 0) - (right ? hl * 0.6 : 0), t);
  const head = (tip: number, dir: 1 | -1, kind: 'full' | 'up' | 'down') => {
    const base = tip - dir * hl;
    const up = kind === 'down' ? y : y - hw;
    const down = kind === 'up' ? y + t / 2 : y + hw;
    const top = kind === 'down' ? y - t / 2 : up;
    return `M${fmt(tip)} ${fmt(y)}L${fmt(base)} ${fmt(top)}L${fmt(base + dir * hl * 0.35)} ${fmt(y)}L${fmt(base)} ${fmt(down)}Z`;
  };
  if (right) d += head(x1, 1, right);
  if (left) d += head(x0, -1, left);
  return d;
}

/** Outline of a sign the fonts lack (DRAWN_SIGNS), starting at x on baseline y. */
function drawnSign(ch: string, x: number, y: number, size: number): string {
  const w = DRAWN_SIGNS[ch] * size;
  const a = x + size * 0.08;
  const b = x + w - size * 0.08;
  const axis = y - size * 0.33;
  switch (ch) {
    case '⊕':
    case '⊖':
      return circled(ch, x, y, size);
    case '→':
      return arrow(a, b, axis, size, 'full', null);
    case '←':
      return arrow(a, b, axis, size, null, 'full');
    case '↔':
      return arrow(a, b, axis, size, 'full', 'full');
    case '⇌':
      return arrow(a, b, axis - size * 0.1, size, 'up', null) + arrow(a, b, axis + size * 0.1, size, null, 'down');
    default: // ⇄
      return arrow(a, b, axis - size * 0.12, size, 'full', null) + arrow(a, b, axis + size * 0.12, size, null, 'full');
  }
}

/**
 * SVG path data with a separator before every number. (opentype.js's toPathData joins a
 * coordinate 0 to the number before it, e.g. "7.13" + "0" → "7.130", which garbles the glyph.)
 */
export function pathData(cmds: readonly { type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number }[]): string {
  const n = (v: number | undefined) => {
    const r = Math.round((v ?? 0) * 100) / 100;
    return (Object.is(r, -0) ? 0 : r).toString();
  };
  let d = '';
  for (const c of cmds) {
    if (c.type === 'M' || c.type === 'L') d += `${c.type}${n(c.x)} ${n(c.y)}`;
    else if (c.type === 'Q') d += `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`;
    else if (c.type === 'C') d += `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`;
    else if (c.type === 'Z') d += 'Z';
  }
  return d;
}

/** Width and outline of one text run starting at (x, y). */
function layoutRun(family: string, r: Run, x: number, y: number, draw: boolean): { width: number; d: string; missing: string } {
  const fonts = fontFaces(family, r.italic, r.bold);
  let d = '';
  let missing = '';
  let w = 0;
  let prev: ReturnType<typeof glyphOf> = null;
  for (const ch of r.text) {
    if (ch in DRAWN_SIGNS) {
      if (draw) d += drawnSign(ch, x + w, y, r.size);
      w += DRAWN_SIGNS[ch] * r.size;
      prev = null;
      continue;
    }
    const g = glyphOf(fonts, ch);
    if (!g) {
      missing += ch;
      w += 0.6 * r.size;
      prev = null;
      continue;
    }
    if (prev && prev.font === g.font) w += (g.font.getKerningValue(prev.glyph, g.glyph) / g.font.unitsPerEm) * r.size;
    if (draw && ch.trim()) d += pathData(g.glyph.getPath(x + w, y, r.size).commands);
    w += ((g.glyph.advanceWidth ?? 0) / g.font.unitsPerEm) * r.size;
    prev = g;
  }
  return { width: w, d, missing };
}

/** The outlines of one <text> element, grouped by colour. */
function textToPath(open: string, body: string): string {
  const family = builtinFont(attr(open, 'font-family')).family;
  const runs = runsOf(open, body);
  let x = num(attr(open, 'x'), 0);
  let y = num(attr(open, 'y'), 0);
  const anchor = attr(open, 'text-anchor');
  if (anchor === 'middle' || anchor === 'end') {
    const total = runs.reduce((w, r) => w + layoutRun(family, r, 0, 0, false).width, 0);
    x -= anchor === 'middle' ? total / 2 : total;
  }
  const byFill = new Map<string, string>();
  let missing = '';
  for (const r of runs) {
    y += r.dy;
    const out = layoutRun(family, r, x, y, true);
    x += out.width;
    missing += out.missing;
    if (out.d) byFill.set(r.fill, (byFill.get(r.fill) ?? '') + out.d);
  }
  const label = runs.map((r) => r.text).join('');
  const paths = [...byFill].map(([fill, d]) => `<path d="${d}" fill="${fill}"/>`).join('');
  // aria-label keeps the text findable for screen readers and search.
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const note = missing ? ` data-missing-glyphs="${esc(missing)}"` : '';
  return `<g role="img" aria-label="${esc(label)}"${note}>${paths}</g>`;
}

/** The SVG with every <text> element (or each one whose content matches `only`) replaced by outlines in the built-in fonts. */
export function outlineText(svg: string, only?: RegExp): string {
  // The embedded drawing data (<metadata>) is never touched.
  const parts = svg.split(/(<metadata[\s\S]*?<\/metadata>)/);
  return parts
    .map((p) => (p.startsWith('<metadata') ? p : p.replace(/<text(\s[^>]*)?>([\s\S]*?)<\/text>/g, (m, open = '', body) => (only && !only.test(body) ? m : textToPath(open, body)))))
    .join('');
}
