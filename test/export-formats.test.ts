import { describe, expect, it } from 'vitest';
import { addPngData, pngDpi, readPngData } from '../src/io/png';
import { parsePath, toEps, toPdf, vectorPicture } from '../src/io/vector';
import { Molecule } from '../src/model/molecule';
import { outlineText } from '../src/render/outline';
import { renderSvgDocument } from '../src/render/render';
import { STYLES } from '../src/render/style';

// A 1×1 transparent PNG.
const PNG1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

function sampleSvg(): string {
  const m = new Molecule();
  const a = m.addAtom('C', 0, 0);
  const b = m.addAtom('O', 1, 0.5);
  m.addBond(a.id, b.id, 2);
  m.addArrow('forward', 0, 2, 3, 2, { above: 'H_2O' });
  return outlineText(renderSvgDocument(m, { style: STYLES[0] } as never));
}

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

describe('PNG data', () => {
  it('embeds the drawing and the resolution, and reads them back', () => {
    const json = '{"format":"csz","molecule":{"atoms":[{"el":"Cl"}]},"note":"ä – η"}';
    const out = addPngData(PNG1, json, 300);
    expect(readPngData(out)).toBe(json);
    expect(pngDpi(out)).toBe(300);
    // Still a PNG with its image data and end.
    expect(latin1(out.subarray(1, 4))).toBe('PNG');
    expect(latin1(out)).toContain('IDAT');
    expect(latin1(out.subarray(out.length - 8, out.length - 4))).toBe('IEND');
    expect(readPngData(PNG1)).toBeNull();
  });
});

describe('vector export', () => {
  it('reads SVG path data with relative commands, quadratics and arcs', () => {
    const d = parsePath('M10 10 l5 0 h5 v5 q5 5 10 0 A5 5 0 0 1 40 15 z');
    expect(d[0]).toEqual(['M', 10, 10]);
    expect(d[1]).toEqual(['L', 15, 10]);
    expect(d[3]).toEqual(['L', 20, 15]);
    expect(d[4][0]).toBe('C');
    const last = d[d.length - 2];
    expect(last[0]).toBe('C');
    expect(last.slice(-2)).toEqual([40, 15]);
    expect(d[d.length - 1]).toEqual(['Z']);
  });

  it('turns masks of crossing bonds into clipping paths and colour blends into pieces', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100pt" height="50pt" viewBox="0 0 100 50">
<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="0"><stop offset="0.4" stop-color="#000"/><stop offset="0.6" stop-color="#f00"/></linearGradient>
<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="50"><rect x="0" y="0" width="100" height="50" fill="#fff"/><line x1="50" y1="0" x2="50" y2="50" stroke="#000" stroke-width="4"/></mask>
<g mask="url(#m)"><line x1="0" y1="25" x2="100" y2="25" stroke="url(#g)" stroke-width="1"/></g></svg>`;
    const pic = vectorPicture(svg);
    expect(pic.cmds[0]).toEqual({ t: 'save' });
    expect(pic.cmds[1].t).toBe('clip');
    const draws = pic.cmds.filter((c) => c.t === 'draw');
    expect(draws.length).toBeGreaterThan(5);
    const first = draws[0] as { stroke: number[] };
    const last = draws[draws.length - 1] as { stroke: number[] };
    expect(first.stroke).toEqual([0, 0, 0]);
    expect(last.stroke).toEqual([1, 0, 0]);
    expect(pic.cmds[pic.cmds.length - 1]).toEqual({ t: 'restore' });
  });

  it('writes a valid one-page PDF with a correct cross-reference table', () => {
    const pdf = toPdf(sampleSvg());
    const s = latin1(pdf);
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    const startxref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(startxref, startxref + 4)).toBe('xref');
    // Every object starts where the table says.
    const offsets = [...s.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    offsets.forEach((o, i) => expect(s.slice(o, o + 7)).toBe(`${i + 1} 0 obj`));
    const len = Number(/\/Length (\d+)/.exec(s)![1]);
    const start = s.indexOf('stream\n') + 7;
    expect(s.slice(start + len, start + len + 10)).toBe('\nendstream');
    // Glyphs as filled outlines, bonds as strokes.
    expect(s).toMatch(/\bf\n/);
    expect(s).toMatch(/\bS\n/);
  });

  it('writes EPS with a bounding box', () => {
    const eps = toEps(sampleSvg());
    expect(eps.startsWith('%!PS-Adobe-3.0 EPSF-3.0')).toBe(true);
    expect(eps).toMatch(/%%BoundingBox: 0 0 \d+ \d+/);
    expect(eps).toContain('curveto');
    expect(eps).toContain('stroke');
    expect(eps.trimEnd().endsWith('%%EOF')).toBe(true);
  });
});
