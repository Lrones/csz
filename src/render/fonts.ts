import { parse, type Font, type Glyph } from 'opentype.js';
import arimoLatin from '@fontsource/arimo/files/arimo-latin-400-normal.woff?inline';
import arimoGreek from '@fontsource/arimo/files/arimo-greek-400-normal.woff?inline';
import arimoLatinI from '@fontsource/arimo/files/arimo-latin-400-italic.woff?inline';
import arimoGreekI from '@fontsource/arimo/files/arimo-greek-400-italic.woff?inline';
import arimoExt from '@fontsource/arimo/files/arimo-latin-ext-400-normal.woff?inline';
import arimoExtI from '@fontsource/arimo/files/arimo-latin-ext-400-italic.woff?inline';
import tinosExt from '@fontsource/tinos/files/tinos-latin-ext-400-normal.woff?inline';
import tinosExtI from '@fontsource/tinos/files/tinos-latin-ext-400-italic.woff?inline';
import tinosLatin from '@fontsource/tinos/files/tinos-latin-400-normal.woff?inline';
import tinosGreek from '@fontsource/tinos/files/tinos-greek-400-normal.woff?inline';
import tinosLatinI from '@fontsource/tinos/files/tinos-latin-400-italic.woff?inline';
import tinosGreekI from '@fontsource/tinos/files/tinos-greek-400-italic.woff?inline';
import arimoLatinB from '@fontsource/arimo/files/arimo-latin-700-normal.woff?inline';
import arimoGreekB from '@fontsource/arimo/files/arimo-greek-700-normal.woff?inline';
import tinosLatinB from '@fontsource/tinos/files/tinos-latin-700-normal.woff?inline';
import tinosGreekB from '@fontsource/tinos/files/tinos-greek-700-normal.woff?inline';

/**
 * Fonts built into CSZ (SIL Open Font License 1.1, from Fontsource). Drawings use only these,
 * so a drawing looks the same on every device, and exported SVGs carry the letters as outlines
 * (see outline.ts): nothing depends on the fonts installed where the file is opened.
 * Arimo has the metrics of Arial/Helvetica, Tinos those of Times New Roman.
 */
export interface BuiltinFont {
  /** CSS font-family value stored in styles and written into the rendered SVG. */
  css: string;
  /** Name shown in the style dialog. */
  label: string;
  family: string;
}

export const BUILTIN_FONTS: BuiltinFont[] = [
  { css: 'Arimo', family: 'Arimo', label: 'Arimo (Arial / Helvetica metrics)' },
  { css: 'Tinos', family: 'Tinos', label: 'Tinos (Times New Roman metrics)' },
];

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
const GREEK = 'U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF';

/** Font files per family and style, in fallback order, each with its Unicode range. */
/** Bold (compound numbers) has Latin and Greek only; other letters fall back to the regular face. */
const FILES: Record<string, { normal: [string, string][]; italic: [string, string][]; bold: [string, string][] }> = {
  Arimo: {
    normal: [[arimoLatin, LATIN], [arimoExt, LATIN_EXT], [arimoGreek, GREEK]],
    italic: [[arimoLatinI, LATIN], [arimoExtI, LATIN_EXT], [arimoGreekI, GREEK]],
    bold: [[arimoLatinB, LATIN], [arimoGreekB, GREEK], [arimoExt, LATIN_EXT]],
  },
  Tinos: {
    normal: [[tinosLatin, LATIN], [tinosExt, LATIN_EXT], [tinosGreek, GREEK]],
    italic: [[tinosLatinI, LATIN], [tinosExtI, LATIN_EXT], [tinosGreekI, GREEK]],
    bold: [[tinosLatinB, LATIN], [tinosGreekB, GREEK], [tinosExt, LATIN_EXT]],
  },
};

/** The built-in font a stored font name stands for: serif fonts become Tinos, anything else Arimo. */
export function builtinFont(css: string | undefined): BuiltinFont {
  const first = (css ?? '').split(',')[0].trim().replace(/^['"]|['"]$/g, '').toLowerCase();
  const exact = BUILTIN_FONTS.find((f) => f.family.toLowerCase() === first);
  if (exact) return exact;
  return /times|georgia|serif|tinos|garamond|cambria|palatino/.test(first) && !/sans/.test(first) ? BUILTIN_FONTS[1] : BUILTIN_FONTS[0];
}

function bytes(dataUrl: string): ArrayBuffer {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

const parsed = new Map<string, Font[]>();

/** Parsed font files of a family and style, in fallback order (bold wins over italic). */
export function fontFaces(family: string, italic = false, bold = false): Font[] {
  const key = `${family}/${bold ? 'b' : italic ? 'i' : 'n'}`;
  let fonts = parsed.get(key);
  if (!fonts) {
    const set = FILES[builtinFont(family).family];
    fonts = (bold ? set.bold : italic ? set.italic : set.normal).map(([url]) => parse(bytes(url)));
    parsed.set(key, fonts);
  }
  return fonts;
}

/**
 * Signs the fonts lack, which CSZ draws itself (outline.ts): advance width in em.
 * Circled charges and the arrows used in schemes and text boxes.
 */
export const DRAWN_SIGNS: Record<string, number> = { '⊕': 0.72, '⊖': 0.72, '→': 1, '←': 1, '↔': 1, '⇌': 1, '⇄': 1 };

/** The glyph for a character and the font it comes from, or null when no built-in file has it. */
export function glyphOf(fonts: Font[], ch: string): { font: Font; glyph: Glyph } | null {
  for (const font of fonts) if (font.hasChar(ch)) return { font, glyph: font.charToGlyph(ch) };
  return null;
}

/** Advance width of a text in a built-in font, in the units of `size` (kerning included). */
export function measureText(family: string, text: string, size: number, italic = false, bold = false): number {
  const fonts = fontFaces(family, italic, bold);
  let w = 0;
  let prev: { font: Font; glyph: Glyph } | null = null;
  for (const ch of text) {
    const g = glyphOf(fonts, ch);
    if (!g) {
      w += (DRAWN_SIGNS[ch] ?? 0.6) * size; // drawn as a shape, or not available
      prev = null;
      continue;
    }
    if (prev && prev.font === g.font) w += (g.font.getKerningValue(prev.glyph, g.glyph) / g.font.unitsPerEm) * size;
    w += ((g.glyph.advanceWidth ?? 0) / g.font.unitsPerEm) * size;
    prev = g;
  }
  return w;
}

let registered = false;

/** Makes the built-in fonts available to the page (the editor's drawing), without any download. */
export function registerFonts(): void {
  if (registered || typeof FontFace === 'undefined' || typeof document === 'undefined') return;
  registered = true;
  for (const [family, set] of Object.entries(FILES)) {
    for (const [style, weight, files] of [['normal', '400', set.normal], ['italic', '400', set.italic], ['normal', '700', set.bold.slice(0, 2)]] as const) {
      for (const [url, range] of files) {
        const face = new FontFace(family, bytes(url), { style, weight, unicodeRange: range });
        document.fonts.add(face);
        face.load().catch(() => undefined);
      }
    }
  }
}

/** Cap height of a built-in font in em (from the font's OS/2 table), used to centre labels on their atom. */
export function capHeight(family: string): number {
  const f = fontFaces(family)[0] as Font & { tables: { os2?: { sCapHeight?: number } } };
  const v = f.tables.os2?.sCapHeight;
  return v ? v / f.unitsPerEm : 0.716;
}

const hulls = new Map<string, { x: number; y: number }[]>();

/**
 * Convex hull of the outlines of a text in em, origin at the start of the baseline, y down
 * (screen). Bonds are clipped against it, so the gap between a bond and a label is the same
 * all around the letter (round O, slanted N...). Curve control points are included, which
 * keeps the hull on the safe (outer) side.
 */
export function textHull(family: string, text: string, italic = false): { x: number; y: number }[] {
  const key = `${builtinFont(family).family}/${italic ? 'i' : 'n'}/${text}`;
  const hit = hulls.get(key);
  if (hit) return hit;
  const fonts = fontFaces(family, italic);
  const pts: { x: number; y: number }[] = [];
  let x = 0;
  for (const ch of text) {
    const g = glyphOf(fonts, ch);
    if (!g) {
      const w = DRAWN_SIGNS[ch] ?? 0.6;
      pts.push({ x, y: 0 }, { x: x + w, y: 0 }, { x: x + w, y: -0.7 }, { x, y: -0.7 });
      x += w;
      continue;
    }
    const path = g.glyph.getPath(x, 0, 1);
    for (const c of path.commands as { type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number }[]) {
      if (c.x !== undefined && c.y !== undefined) pts.push({ x: c.x, y: c.y });
      if (c.x1 !== undefined && c.y1 !== undefined) pts.push({ x: c.x1, y: c.y1 });
      if (c.x2 !== undefined && c.y2 !== undefined) pts.push({ x: c.x2, y: c.y2 });
    }
    x += (g.glyph.advanceWidth ?? 0) / g.font.unitsPerEm;
  }
  const hull = convexHull(pts);
  hulls.set(key, hull);
  return hull;
}

/** Convex hull (Andrew's monotone chain), counter-clockwise in screen coordinates. */
export function convexHull(points: { x: number; y: number }[]): { x: number; y: number }[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: { x: number; y: number }[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: { x: number; y: number }[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
