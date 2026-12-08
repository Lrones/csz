import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { ARROW_KINDS, Molecule } from '../src/model/molecule';
import { arrowExtent, arrowMetrics, arrowPartAt, arrowSvg, conditionBoxes, fitArrowToText } from '../src/render/arrows';
import { bounds, renderBody, renderSvgDocument } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { eraseAt } from '../src/editor/erase';

const style = STYLES[0];

describe('scheme arrows', () => {
  it('survive a .csz round trip with kind and conditions', () => {
    const m = new Molecule();
    m.addAtom('C', 0, 0);
    const a = m.addArrow('equilibrium', 1, 0, 3.5, 0, { above: 'H_2SO_4 (cat.)', below: 'EtOH\n80 °C, 3 h' });
    const r = m.addArrow('retro', 0, 2, 2, 2);
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.arrows.get(a.id)).toEqual({ id: a.id, kind: 'equilibrium', x1: 1, y1: 0, x2: 3.5, y2: 0, above: 'H_2SO_4 (cat.)', below: 'EtOH\n80 °C, 3 h' });
    expect(back.arrows.get(r.id)).toEqual({ id: r.id, kind: 'retro', x1: 0, y1: 2, x2: 2, y2: 2 });
    expect(back.addAtom('O', 0, 0).id).toBeGreaterThan(r.id);
  });

  it('read an unknown kind as a reaction arrow and reject broken coordinates', () => {
    const doc = { format: 'csz', version: 0, molecule: { atoms: [], bonds: [], haptics: [], arrows: [{ id: 1, kind: 'zigzag', x1: 0, y1: 0, x2: 1, y2: 0 }] } };
    expect(parseCsz(JSON.stringify(doc)).molecule.arrows.get(1)!.kind).toBe('forward');
    doc.molecule.arrows[0].x2 = 'x' as unknown as number;
    expect(() => parseCsz(JSON.stringify(doc))).toThrow(/arrow/i);
  });

  it('are copied by clone and merge', () => {
    const m = new Molecule();
    m.addArrow('forward', 0, 0, 2, 0, { above: 'hν' });
    expect(m.clone().arrows.size).toBe(1);
    const n = new Molecule();
    n.merge(m, 1, 2);
    expect([...n.arrows.values()][0]).toMatchObject({ x1: 1, y1: 2, x2: 3, y2: 2, above: 'hν' });
  });

  it('draw every kind, heads scaled with the line width', () => {
    for (const kind of ARROW_KINDS) {
      const m = new Molecule();
      m.addArrow(kind, 0, 0, 3, 0);
      const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true });
      expect(svg).toContain('class="arrow"');
    }
    const m = arrowMetrics(style);
    expect(m.head).toBeCloseTo(10 * style.lineWidth);
    expect(m.width).toBeCloseTo(2.5 * style.lineWidth);
    // An equilibrium arrow is two half-headed arrows: two triangles of three points each.
    const eq = arrowSvg({ id: 1, kind: 'equilibrium', x1: 0, y1: 0, x2: 3, y2: 0 }, style);
    expect(eq.match(/<path d="M[^"]*Z"/g)).toHaveLength(2);
    expect(eq.match(/<line /g)).toHaveLength(2);
    const failed = arrowSvg({ id: 1, kind: 'failed', x1: 0, y1: 0, x2: 3, y2: 0 }, style);
    expect(failed.match(/<line /g)).toHaveLength(3); // shaft and the two strokes of the cross
    expect(arrowSvg({ id: 1, kind: 'dashed', x1: 0, y1: 0, x2: 3, y2: 0 }, style)).toContain('stroke-dasharray');
  });

  it('write conditions above and below a horizontal arrow, centred, clear of the shaft', () => {
    const a = { id: 1, kind: 'forward' as const, x1: 0, y1: 0, x2: 4, y2: 0, above: 'PhB(OH)_2', below: 'THF, 60 °C' };
    const [above, below] = conditionBoxes(a, style);
    const k = style.bondLength;
    expect(above.side).toBe('above');
    expect(above.y2).toBeLessThan(0);
    expect(below.y1).toBeGreaterThan(0);
    expect((above.x1 + above.x2) / 2).toBeCloseTo(2 * k);
    expect((below.x1 + below.x2) / 2).toBeCloseTo(2 * k);
    expect(above.anchor).toBe('middle');
    // A leftward arrow keeps "above" above.
    const [l] = conditionBoxes({ ...a, x1: 4, x2: 0, below: undefined }, style);
    expect(l.y2).toBeLessThan(0);
  });

  it('set conditions beside a vertical arrow flush towards it (right = above)', () => {
    const [right, left] = conditionBoxes({ id: 1, kind: 'forward', x1: 0, y1: 0, x2: 0, y2: 3, above: 'NaBH_4', below: 'MeOH' }, style);
    expect(right.x1).toBeGreaterThan(0);
    expect(right.anchor).toBe('start');
    expect(left.x2).toBeLessThan(0);
    expect(left.anchor).toBe('end');
  });

  it('grow to fit long conditions, about their middle, and never shrink', () => {
    const a = { id: 1, kind: 'forward' as const, x1: 0, y1: 0, x2: 1, y2: 0, above: 'Pd(PPh_3)_4 (5 mol%), K_2CO_3' };
    expect(fitArrowToText(a, style)).toBe(true);
    expect(a.x1 + a.x2).toBeCloseTo(1);
    const box = conditionBoxes(a, style)[0];
    expect((a.x2 - a.x1) * style.bondLength).toBeGreaterThan(box.x2 - box.x1);
    expect(fitArrowToText(a, style)).toBe(false);
    const long = { id: 2, kind: 'forward' as const, x1: 0, y1: 0, x2: 9, y2: 0, above: 'hν' };
    expect(fitArrowToText(long, style)).toBe(false);
    expect(long.x2).toBe(9);
  });

  it('are hit at their ends, their body and their conditions, and erased', () => {
    const a = { id: 1, kind: 'forward' as const, x1: 0, y1: 0, x2: 3, y2: 0, above: 'Δ' };
    expect(arrowPartAt(a, { x: 3.05, y: 0 }, style)).toBe('head');
    expect(arrowPartAt(a, { x: 0, y: 0.05 }, style)).toBe('tail');
    expect(arrowPartAt(a, { x: 1.5, y: 0.1 }, style)).toBe('body');
    const box = conditionBoxes(a, style)[0];
    const k = style.bondLength;
    expect(arrowPartAt(a, { x: (box.x1 + box.x2) / 2 / k, y: (box.y1 + box.y2) / 2 / k }, style)).toBe('body');
    expect(arrowPartAt(a, { x: 1.5, y: 1.5 }, style)).toBeNull();
    const m = new Molecule();
    m.addArrow('forward', 0, 0, 3, 0);
    expect(eraseAt(m, { x: 1.5, y: 0.05 })).toBe(true);
    expect(m.arrows.size).toBe(0);
  });

  it('count for the bounds of an exported scheme', () => {
    const m = new Molecule();
    m.addArrow('forward', 0, 0, 3, 0, { above: 'Br_2', below: 'CH_2Cl_2' });
    const e = arrowExtent(m.arrows.values().next().value!, style);
    const b = bounds(m, style);
    expect(b.w).toBeCloseTo(e.x2 - e.x1);
    expect(b.h).toBeCloseTo(e.y2 - e.y1);
    const svg = renderSvgDocument(m, { style, colors: 'mono', dativeArrows: true });
    expect(svg).toContain('class="arrow"');
    expect(svg).not.toContain('NaN');
  });
});

describe('double bond placement', () => {
  it('puts the second line of an aldehyde C=O on the inner side, keeps ketones and CO2 centred', async () => {
    const { Molecule } = await import('../src/model/molecule');
    const { doubleBondPlacement } = await import('../src/render/render');
    // R–CH=O: ring carbon below, C=O up and to the right.
    const m = new Molecule();
    const r = m.addAtom('C', 0, 1);
    const c = m.addAtom('C', 0, 0);
    const o = m.addAtom('O', 0.866, -0.5);
    m.addBond(r.id, c.id);
    const co = m.addBond(c.id, o.id, 2);
    const side = doubleBondPlacement(m, co);
    expect(side).not.toBe(0);
    // Same side as the other bond, seen along C→O.
    const nx = -(o.y - c.y);
    const ny = o.x - c.x;
    expect(Math.sign((r.x - c.x) * nx + (r.y - c.y) * ny)).toBe(side);
    // Ketone: centred.
    m.addBond(c.id, m.addAtom('C', -0.866, -0.5).id);
    expect(doubleBondPlacement(m, co)).toBe(0);
    // CO2: centred.
    const k = new Molecule();
    const o1 = k.addAtom('O', -1, 0);
    const c2 = k.addAtom('C', 0, 0);
    const o2 = k.addAtom('O', 1, 0);
    k.addBond(o1.id, c2.id, 2);
    expect(doubleBondPlacement(k, k.addBond(c2.id, o2.id, 2))).toBe(0);
  });
});
