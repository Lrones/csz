import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { arrangeScheme } from '../src/editor/arrange';
import { alignObjects, distributeObjects, mirrorObjects } from '../src/editor/align';
import { STYLES } from '../src/render/style';
import { GENERIC_MARK, shownSymbol } from '../src/model/elements';
import { fromMolfileV3000 as fromMolfile, toMolfileV3000 } from '../src/io/molfile';
import { renderBody } from '../src/render/render';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { radiusFromHandle, radiusHandle, shapePartAt, shapeSvg } from '../src/render/shapes';

const style = STYLES[0];

/** A short chain of n carbons starting at (x, y), zig-zag. */
function chain(m: Molecule, x: number, y: number, n = 3): number[] {
  const ids: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = m.addAtom('C', x + i * 0.87, y - (i % 2) * 0.5);
    if (ids.length) m.addBond(ids[ids.length - 1], a.id);
    ids.push(a.id);
  }
  return ids;
}

describe('arrange with reference atoms', () => {
  it('puts the selected atoms of each structure on the centre line, not the structures’ middles', () => {
    const m = new Molecule();
    const s1 = chain(m, 0, 0, 3);
    // A taller structure: a long chain hanging down from its reference atom.
    const s2 = chain(m, 5, 0.2, 3);
    const tail = chain(m, 5, 1.2, 1);
    m.addBond(s2[0], tail[0]);
    const tail2 = m.addAtom('C', 5, 2.2);
    m.addBond(tail[0], tail2.id);
    m.addArrow('forward', 3, 0.5, 4, 0.5);
    const ref = new Set([s1[1], s2[1]]);
    expect(arrangeScheme(m, style, null, null, null, ref)).toBe(1);
    expect(m.atom(s2[1]).y).toBeCloseTo(m.atom(s1[1]).y, 5);
  });
});

describe('align, distribute, mirror', () => {
  it('aligns the selected structures on a common edge and spaces three evenly', () => {
    const m = new Molecule();
    const a = chain(m, 0, 0);
    const b = chain(m, 3, 2);
    const c = chain(m, 9, -1);
    const sel = { atoms: [...a, ...b, ...c], arrows: [], texts: [], shapes: [] };
    expect(alignObjects(m, style, sel, 'top')).toBe(3);
    const top = (ids: number[]) => Math.min(...ids.map((id) => m.atom(id).y));
    expect(top(b)).toBeCloseTo(top(a), 5);
    expect(top(c)).toBeCloseTo(top(a), 5);
    expect(distributeObjects(m, style, sel, 'x')).toBe(3);
    const lo = (ids: number[]) => Math.min(...ids.map((id) => m.atom(id).x));
    const hi = (ids: number[]) => Math.max(...ids.map((id) => m.atom(id).x));
    expect(lo(b) - hi(a)).toBeCloseTo(lo(c) - hi(b), 5);
    // Only two objects: nothing to space.
    expect(distributeObjects(m, style, { atoms: [...a, ...b], arrows: [], texts: [], shapes: [] }, 'x')).toBe(0);
  });

  it('mirrors to the true mirror image: wedges stay, positions, sides and angles flip', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const f = m.addAtom('F', 1, 0);
    const o = m.addAtom('O', -0.5, 0.87);
    o.hAngle = 0;
    m.addBond(c.id, f.id, 1, { stereo: 'wedge' });
    const d = m.addBond(c.id, o.id, 2);
    d.position = 1;
    const ar = m.addArrow('forward', 2, 0, 3, 0);
    ar.via = [{ x: 2.5, y: -0.4, hx: 0.3, hy: 0 }];
    expect(mirrorObjects(m, style, null, 'x')).toBe(true);
    expect(m.atom(f.id).x).toBeLessThan(m.atom(c.id).x);
    expect(m.bonds.get([...m.bonds.keys()][0])!.stereo).toBe('wedge');
    expect(d.position).toBe(-1);
    expect(Math.abs(o.hAngle!)).toBe(180);
    expect(ar.x2).toBeLessThan(ar.x1);
    expect(ar.via[0].hx).toBe(-0.3);
  });
});

describe('generic groups', () => {
  it('keep aryl (Ar) apart from argon in drawings and molfiles', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const ar = m.addAtom(`Ar${GENERIC_MARK}`, 1, 0);
    const argon = m.addAtom('Ar', 3, 0);
    m.addBond(c.id, ar.id);
    expect(shownSymbol(ar.el)).toBe('Ar');
    const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true });
    expect(svg).not.toContain(GENERIC_MARK);
    const back = fromMolfile(toMolfileV3000(m));
    const els = [...back.atoms.values()].map((a) => a.el);
    expect(els).toContain(`Ar${GENERIC_MARK}`);
    expect(els).toContain('Ar');
    expect(parseCsz(serializeCsz(m)).molecule.atoms.get(ar.id)!.el).toBe(`Ar${GENERIC_MARK}`);
    expect(argon.el).toBe('Ar');
  });
});

describe('rectangle corner radius', () => {
  it('rounds the corners by its radius, set with the handle', () => {
    const m = new Molecule();
    const r = m.addShape('rect', 0, 0, 4, 2);
    expect(shapeSvg(r, style)).not.toContain('rx=');
    const h = radiusHandle(r)!;
    expect(shapePartAt(r, h)).toBe('radius');
    r.radius = radiusFromHandle(r, { x: h.x + 0.3, y: h.y + 0.3 });
    expect(r.radius).toBeGreaterThan(0.3);
    expect(shapeSvg(r, style)).toContain('rx=');
    expect(radiusFromHandle(r, { x: 0.05, y: 0.05 })).toBe(0);
    expect(parseCsz(serializeCsz(m)).molecule.shapes.get(r.id)!.radius).toBeCloseTo(r.radius, 2);
  });
});
