import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { Molecule } from '../src/model/molecule';
import { bounds, renderBody } from '../src/render/render';
import { shapePartAt, shapeSvg } from '../src/render/shapes';
import { STYLES } from '../src/render/style';
import { eraseAt } from '../src/editor/erase';

const style = STYLES[0];

describe('shapes', () => {
  it('survive a .csz round trip, with outline and fill', () => {
    const m = new Molecule();
    const r = m.addShape('roundrect', 0, 0, 4, 2, { dashed: true, fill: '#FFF6C2' });
    const l = m.addShape('line', 0, 3, 2, 3);
    const back = parseCsz(serializeCsz(m)).molecule;
    // An old rounded rectangle is read as a rectangle with its corner radius.
    expect(back.shapes.get(r.id)).toEqual({ id: r.id, kind: 'rect', x1: 0, y1: 0, x2: 4, y2: 2, dashed: true, fill: '#fff6c2', radius: 0.3 });
    expect(back.shapes.get(l.id)).toEqual({ id: l.id, kind: 'line', x1: 0, y1: 3, x2: 2, y2: 3 });
    const n = new Molecule();
    n.merge(back, 1, 1);
    expect([...n.shapes.values()][0]).toMatchObject({ x1: 1, y1: 1, x2: 5, y2: 3 });
  });

  it('draw under the structure and count for the bounds', () => {
    const m = new Molecule();
    m.addAtom('C', 1, 1);
    m.addShape('rect', -1, -1, 3, 3, { fill: '#f1f1f1' });
    const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true });
    expect(svg.indexOf('class="shape"')).toBeLessThan(svg.indexOf('<text') === -1 ? Infinity : svg.indexOf('<text'));
    expect(bounds(m, style).w).toBeGreaterThan(4 * style.bondLength - 1);
    expect(shapeSvg({ id: 1, kind: 'ellipse', x1: 0, y1: 0, x2: 2, y2: 1 }, style)).toContain('<ellipse');
    expect(shapeSvg({ id: 1, kind: 'rect', x1: 0, y1: 0, x2: 2, y2: 1, dashed: true }, style)).toContain('stroke-dasharray');
  });

  it('can be dotted, wide and coloured (kept in .csz)', () => {
    const dotted = shapeSvg({ id: 1, kind: 'line', x1: 0, y1: 0, x2: 2, y2: 0, dotted: true }, style);
    expect(dotted).toMatch(/stroke-dasharray="0 [\d.]+"/);
    expect(dotted).toContain('stroke-linecap="round"');
    const wide = shapeSvg({ id: 1, kind: 'ellipse', x1: 0, y1: 0, x2: 2, y2: 1, bold: true }, style);
    expect(Number(/stroke-width="([\d.]+)"/.exec(wide)![1])).toBeGreaterThan(style.lineWidth * 1.5);
    const m = new Molecule();
    const s = m.addShape('ellipse', 0, 0, 2, 1, { dotted: true, dashed: true, bold: true, color: '#D62728' });
    const back = parseCsz(serializeCsz(m)).molecule.shapes.get(s.id)!;
    expect(back).toMatchObject({ dotted: true, bold: true, color: '#d62728' });
    expect(back.dashed).toBeUndefined();
  });

  it('are hit at the outline, the resize corner and (when filled) inside; the eraser takes the outline only', () => {
    const r = { id: 1, kind: 'rect' as const, x1: 0, y1: 0, x2: 4, y2: 2 };
    expect(shapePartAt(r, { x: 4, y: 2 })).toBe('corner');
    expect(shapePartAt(r, { x: 2, y: 0.05 })).toBe('body');
    expect(shapePartAt(r, { x: 2, y: 1 })).toBeNull();
    expect(shapePartAt({ ...r, fill: '#f1f1f1' }, { x: 2, y: 1 })).toBe('body');
    const e = { id: 2, kind: 'ellipse' as const, x1: 0, y1: 0, x2: 4, y2: 2 };
    expect(shapePartAt(e, { x: 2, y: 0.02 })).toBe('body');
    expect(shapePartAt(e, { x: 0.1, y: 0.1 })).toBeNull();
    const m = new Molecule();
    m.addShape('rect', 0, 0, 4, 2, { fill: '#f1f1f1' });
    expect(eraseAt(m, { x: 2, y: 1 })).toBe(false);
    expect(eraseAt(m, { x: 2, y: 2 })).toBe(true);
  });
});

describe('own atom colour', () => {
  it('survives a .csz round trip and colours the label', () => {
    const m = new Molecule();
    const o = m.addAtom('O', 0, 0);
    o.color = '#e0245e';
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.atoms.get(o.id)!.color).toBe('#e0245e');
    const svg = renderBody(back, { style, colors: 'mono', dativeArrows: true });
    expect(svg.toLowerCase()).toContain('#e0245e');
  });
});

describe('bold text markup', () => {
  it('reads **bold** parts in free text and draws them bold', async () => {
    const { textSegs } = await import('../src/model/label-parser');
    expect(textSegs('M= Zr (**C**), Hf (**3c**)')).toEqual([
      { text: 'M= Zr (', kind: 'normal' },
      { text: 'C', kind: 'normal', bold: true },
      { text: '), Hf (', kind: 'normal' },
      { text: '3c', kind: 'normal', bold: true },
      { text: ')', kind: 'normal' },
    ]);
    expect(textSegs('**a** *p*-Tol')[2]).toEqual({ text: 'p', kind: 'italic' });
    const m = new Molecule();
    m.addText(0, 0, 'see **2**');
    expect(renderBody(m, { style, colors: 'mono', dativeArrows: true })).toContain('font-weight="bold">2<');
  });
});
