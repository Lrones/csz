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
    expect(back.shapes.get(r.id)).toEqual({ id: r.id, kind: 'roundrect', x1: 0, y1: 0, x2: 4, y2: 2, dashed: true, fill: '#fff6c2' });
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
