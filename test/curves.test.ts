import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { Molecule } from '../src/model/molecule';
import { bendThrough, bezierAt, curveGeometry, curvePartAt, curveSvg } from '../src/render/curves';
import { bounds, renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { eraseAt } from '../src/editor/erase';

const style = STYLES[0];

/** Hydroxide next to a carbonyl group: O⁻ attacks C, the C=O π electrons go onto O. */
function carbonyl() {
  const m = new Molecule();
  const c = m.addAtom('C', 0, 0);
  const o = m.addAtom('O', 0, -1);
  const co = m.addBond(c.id, o.id, 2);
  m.addBond(c.id, m.addAtom('C', -0.87, 0.5).id);
  m.addBond(c.id, m.addAtom('C', 0.87, 0.5).id);
  const oh = m.addAtom('O', -1.6, 1.4, { charge: -1 });
  return { m, c, o, co, oh };
}

const d = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y);

describe('curved arrows', () => {
  it('survive a .csz round trip with their anchors', () => {
    const { m, c, o, co, oh } = carbonyl();
    const a = m.addCurve('pair', { atom: oh.id }, { atom: c.id });
    const b = m.addCurve('single', { bond: co.id }, { x: 1.5, y: -2 }, { bend: -0.6 });
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.curves.get(a.id)).toEqual({ id: a.id, kind: 'pair', from: { atom: oh.id }, to: { atom: c.id } });
    expect(back.curves.get(b.id)).toEqual({ id: b.id, kind: 'single', from: { bond: co.id }, to: { x: 1.5, y: -2 }, bend: -0.6 });
    expect(o.id).toBeGreaterThan(0);
  });

  it('reject files whose curved arrow points at a missing atom', () => {
    const doc = { format: 'csz', version: 0, molecule: { atoms: [], bonds: [], haptics: [], curves: [{ id: 1, kind: 'pair', from: { atom: 7 }, to: { x: 0, y: 0 } }] } };
    expect(() => parseCsz(JSON.stringify(doc))).toThrow(/curved arrow/i);
  });

  it('go when their atom or bond goes, and move with the atoms', () => {
    const { m, c, co, oh } = carbonyl();
    const a = m.addCurve('pair', { atom: oh.id }, { atom: c.id });
    const b = m.addCurve('pair', { bond: co.id }, { x: 1, y: -1 });
    const before = curveGeometry(m, a)!.p0;
    oh.x -= 1;
    expect(curveGeometry(m, a)!.p0.x).toBeLessThan(before.x - 0.5);
    m.removeBond(co.id);
    expect(m.curves.has(b.id)).toBe(false);
    m.removeAtom(oh.id);
    expect(m.curves.has(a.id)).toBe(false);
  });

  it('are copied with a part only when both ends go along, under new ids when merged', () => {
    const { m, c, co, oh } = carbonyl();
    m.addCurve('pair', { atom: oh.id }, { atom: c.id });
    m.addCurve('pair', { bond: co.id }, { atom: co.b });
    expect(m.subset([oh.id, c.id]).curves.size).toBe(1);
    expect(m.clone().curves.size).toBe(2);
    const n = new Molecule();
    n.merge(m, 5, 0);
    const curves = [...n.curves.values()];
    expect(curves).toHaveLength(2);
    for (const cv of curves) expect(curveGeometry(n, cv)).not.toBeNull();
  });

  it('start off the electrons and stop short of a labelled sink, bulging to the freer side', () => {
    const { m, c, o, co, oh } = carbonyl();
    const g = curveGeometry(m, m.addCurve('pair', { atom: oh.id }, { atom: c.id }))!;
    expect(d(g.p0, oh)).toBeGreaterThan(0.25); // clear of the O⁻ label
    expect(d(g.p3, c)).toBeGreaterThan(0.15);
    const mid = bezierAt(g, 0.5);
    // Away from the other atoms: the curve's middle is not between the methyl groups.
    expect(Math.min(...[...m.atoms.values()].map((a) => d(a, mid)))).toBeGreaterThan(0.3);
    // A bond's electrons onto its own atom: a short span, but still a visible curve beside O.
    const h = curveGeometry(m, m.addCurve('pair', { bond: co.id }, { atom: o.id }))!;
    expect(Math.abs(h.h)).toBeGreaterThanOrEqual(0.5);
    expect(d(h.p3, o)).toBeGreaterThan(0.3);
  });

  it('bend through the pointer and flip side with the sign', () => {
    const { m, c, oh } = carbonyl();
    const cv = m.addCurve('pair', { atom: oh.id }, { atom: c.id });
    const s = { x: oh.x, y: oh.y };
    const e = { x: c.x, y: c.y };
    const n = { x: e.y - s.y, y: -(e.x - s.x) };
    const l = Math.hypot(n.x, n.y);
    const mid = { x: (s.x + e.x) / 2 + (n.x / l) * 0.8, y: (s.y + e.y) / 2 + (n.y / l) * 0.8 };
    cv.bend = bendThrough(m, cv, mid)!;
    expect(cv.bend).toBeGreaterThan(0);
    expect(curveGeometry(m, cv)!.side).toBe(1);
    cv.bend = -cv.bend;
    expect(curveGeometry(m, cv)!.side).toBe(-1);
  });

  it('draw a full head for a pair and a half head for one electron', () => {
    const { m, c, oh } = carbonyl();
    const pair = curveSvg(m, m.addCurve('pair', { atom: oh.id }, { atom: c.id }), style);
    const single = curveSvg(m, m.addCurve('single', { atom: oh.id }, { atom: c.id }), style);
    const points = (svg: string) => svg.match(/<path d="M[^"]*Z"/)![0].split('L').length;
    expect(points(pair)).toBe(4);
    expect(points(single)).toBe(3);
    expect(renderBody(m, { style, colors: 'mono', dativeArrows: true })).toContain('curved-arrow');
    expect(bounds(m, style).w).toBeGreaterThan(0);
  });

  it('are hit along the curve and erased', () => {
    const { m, c, oh } = carbonyl();
    const cv = m.addCurve('pair', { atom: oh.id }, { atom: c.id });
    const g = curveGeometry(m, cv)!;
    expect(curvePartAt(m, cv, bezierAt(g, 0.5))).toBe('body');
    expect(curvePartAt(m, cv, g.p3)).toBe('head');
    expect(curvePartAt(m, cv, g.p0)).toBe('tail');
    expect(eraseAt(m, bezierAt(g, 0.5))).toBe(true);
    expect(m.curves.size).toBe(0);
  });
});

describe('curved arrows from lone pairs', () => {
  it('shows the lone pairs of the source atom and starts the arrow at one of them', async () => {
    const { Molecule } = await import('../src/model/molecule');
    const { renderBody, lonePairSpots } = await import('../src/render/render');
    const { curveGeometry } = await import('../src/render/curves');
    const { STYLES } = await import('../src/render/style');
    const style = STYLES[0];
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const o = m.addAtom('O', 1, 0, { charge: -1 });
    const c2 = m.addAtom('C', -0.5, 0.866);
    m.addBond(c.id, o.id);
    m.addBond(c.id, c2.id);
    const plain = renderBody(m, { style, colors: 'mono', dativeArrows: true });
    expect(plain).not.toContain('<circle');
    const arrow = m.addCurve('pair', { atom: o.id }, { bond: m.bondBetween(c.id, o.id)!.id });
    const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true });
    // Three lone pairs on O−: six dots.
    expect(svg.match(/<circle/g)?.length).toBe(6);
    const spots = lonePairSpots(m, o, style);
    expect(spots.length).toBe(3);
    const g = curveGeometry(m, arrow, style)!;
    const nearest = Math.min(...spots.map((q) => Math.hypot(q.x - g.p0.x, q.y - g.p0.y)));
    expect(nearest).toBeLessThan(0.15);
    // An atom told to hide its pairs keeps them hidden.
    o.lonePairs = false;
    expect(renderBody(m, { style, colors: 'mono', dativeArrows: true })).not.toContain('<circle');
  });
});
