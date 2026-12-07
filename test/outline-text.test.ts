import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { renderSvgDocument } from '../src/render/render';
import { STYLES, normalizeStyle } from '../src/render/style';
import { outlineText } from '../src/render/outline';
import { builtinFont, measureText } from '../src/render/fonts';
import { cszMetadata, extractCszFromSvg } from '../src/io/svg-embed';
import { serializeCsz } from '../src/io/csz';

function ethanol(): Molecule {
  const m = new Molecule();
  const a = m.addAtom('C', 0, 0);
  const b = m.addAtom('C', 0.87, -0.5);
  const c = m.addAtom('O', 1.73, 0);
  m.addBond(a.id, b.id, 1);
  m.addBond(b.id, c.id, 1);
  return m;
}

describe('built-in fonts', () => {
  it('maps any font name to a built-in font', () => {
    expect(builtinFont('Arial, Helvetica, sans-serif').css).toBe('Arimo');
    expect(builtinFont("'Times New Roman', Times, serif").css).toBe('Tinos');
    expect(builtinFont('Comic Sans MS').css).toBe('Arimo');
    expect(normalizeStyle({ fontFamily: 'Georgia, serif' }).fontFamily).toBe('Tinos');
    for (const s of STYLES) expect(s.fontFamily).toBe('Arimo');
  });

  it('measures with real metrics (Arial-compatible widths)', () => {
    // Arial: "O" is 0.778 em, "H" 0.722 em.
    expect(measureText('Arimo', 'O', 10)).toBeCloseTo(7.78, 1);
    expect(measureText('Arimo', 'H', 10)).toBeCloseTo(7.22, 1);
  });
});

describe('SVG export with outlined text', () => {
  it('replaces every <text> with paths and keeps the drawing data', () => {
    const mol = ethanol();
    const svg = renderSvgDocument(mol, { style: STYLES[0], colors: 'mono', dativeArrows: true }, cszMetadata(serializeCsz(mol)));
    expect(svg).toContain('<text');
    const out = outlineText(svg);
    expect(out).not.toMatch(/<text[\s>]/);
    expect(out).not.toContain('font-family');
    expect(out).toMatch(/<g role="img" aria-label="O[^"]*"[^>]*><path d="M/);
    expect(extractCszFromSvg(out)).toBe(extractCszFromSvg(svg));
  });

  it('lays out tspans, sub- and superscripts and anchors', () => {
    const svg = '<svg><text x="10" y="20" text-anchor="middle" font-size="10" font-family="Arimo" fill="#f00">CH<tspan font-size="7" dy="2.2">3</tspan></text></svg>';
    const out = outlineText(svg);
    expect(out).toContain('fill="#f00"');
    const xs = [...out.matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
    const w = measureText('Arimo', 'CH', 10) + measureText('Arimo', '3', 7);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(10 - w / 2 - 0.5);
    expect(Math.max(...xs)).toBeLessThanOrEqual(10 + w / 2 + 0.5);
  });

  it('draws circled charges, which the fonts lack', () => {
    const out = outlineText('<svg><text x="0" y="0" font-size="10" font-family="Arimo" fill="#000">⊕</text></svg>');
    expect(out).toContain('<path d="M');
    expect(out).not.toContain('data-missing-glyphs');
  });
});

describe('extended characters', () => {
  it('has Latin Extended letters and draws reaction arrows', async () => {
    const { missingGlyphs } = await import('../src/render/outline');
    const out = outlineText('<svg><text x="0" y="0" font-size="10" font-family="Arimo" fill="#000">łčő A → B ⇌ C ← ↔ ⇄</text></svg>');
    expect(missingGlyphs(out)).toBe('');
    const tinos = outlineText('<svg><text x="0" y="0" font-size="10" font-family="Tinos" fill="#000">Łódź</text></svg>');
    expect(missingGlyphs(tinos)).toBe('');
  });

  it('reports characters no built-in font has', async () => {
    const { missingGlyphs } = await import('../src/render/outline');
    expect(missingGlyphs(outlineText('<svg><text x="0" y="0" font-size="10" font-family="Arimo" fill="#000">a 中 b</text></svg>'))).toBe('中');
  });
});

describe('path data of outlined glyphs', () => {
  it('keeps a coordinate 0 apart from the number before it', async () => {
    const { pathData } = await import('../src/render/outline');
    const d = pathData([
      { type: 'M', x: 1, y: 7.13 },
      { type: 'Q', x1: -0.75, y1: 7.13, x: 0, y: 6.71 },
      { type: 'Z' },
    ]);
    expect(d).toBe('M1 7.13Q-0.75 7.13 0 6.71Z');
  });
});
