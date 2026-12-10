import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { ARROW_KINDS, Molecule, isPair, partsOf, reverseArrow, setParts, type Arrow } from '../src/model/molecule';
import { arrowExtent, arrowMetrics, arrowPartAt, arrowShapeSvg, arrowSvg, conditionBoxes, fitArrowToText } from '../src/render/arrows';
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
    // An equilibrium arrow is two half-headed arrows: two shafts and two harpoons.
    const eq = arrowSvg({ id: 1, kind: 'equilibrium', x1: 0, y1: 0, x2: 3, y2: 0 }, style);
    expect(eq.match(/<path d="M[^"]*Z" fill/g)).toHaveLength(2);
    expect(eq.match(/fill="none"/g)).toHaveLength(2);
    // Crossed out: the two strokes of the cross, each over a white margin.
    const failed = arrowSvg({ id: 1, kind: 'failed', x1: 0, y1: 0, x2: 3, y2: 0 }, style);
    expect(failed.match(/<line /g)).toHaveLength(4);
    expect(failed.match(/class="halo"/g)).toHaveLength(2);
    const blocked = arrowSvg({ id: 1, kind: 'blocked', x1: 0, y1: 0, x2: 3, y2: 0 }, style);
    expect(blocked.match(/class="halo"/g)).toHaveLength(2);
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
    expect(arrowPartAt(a, { x: 1.0, y: 0.1 }, style)).toBe('body');
    // The round handle in the middle bends the arrow.
    expect(arrowPartAt(a, { x: 1.5, y: 0.05 }, style)).toBe('bend');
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

describe('arrow heads and curves', () => {
  it('harpoon: the tip lies on the inner edge of the shaft, the barb as wide as a full head', async () => {
    const { harpoonPath } = await import('../src/render/arrows');
    const m = arrowMetrics(style);
    const lw = style.lineWidth;
    const path = harpoonPath({ x: 100, y: 0 }, { x: 100 - m.center, y: 0 }, { x: 0, y: -1 }, m, lw);
    const nums = path.match(/-?[\d.]+/g)!.map(Number);
    // Tip on the inner edge (below the centre line by half the line width).
    expect(nums[0]).toBeCloseTo(100);
    expect(nums[1]).toBeCloseTo(lw / 2, 1);
    // Barb at the full head's half width, outwards.
    expect(nums[3]).toBeCloseTo(-m.width, 1);
  });

  it('equilibrium position: the back arrow is shorter when the equilibrium lies on the product side', () => {
    const k = style.bondLength;
    const xs = (bias: number) => {
      const svg = arrowSvg({ id: 1, kind: 'equilibrium', x1: 0, y1: 0, x2: 4, y2: 0, bias }, style);
      const shafts = [...svg.matchAll(/<path d="M([-\d.]+) [-\d.]+L([-\d.]+) [-\d.]+" fill="none"/g)].map((m) => Math.abs(Number(m[2]) - Number(m[1])));
      return shafts;
    };
    const [even1, even2] = xs(0);
    const [up, low] = xs(0.3);
    expect(Math.abs(even1 - even2)).toBeLessThan(1e-6);
    expect(up).toBeCloseTo(even1);
    expect(low).toBeLessThan(up - 0.25 * 4 * k);
  });

  it('curved arrows pass through their points; a point is inserted in order', async () => {
    const { arrowLine, addArrowPoint, distToArrow } = await import('../src/render/arrows');
    const a = { id: 1, kind: 'forward' as const, x1: 0, y1: 0, x2: 4, y2: 0, via: [{ x: 2, y: -1 }] };
    expect(distToArrow(a, { x: 2, y: -1 })).toBeLessThan(0.01);
    expect(arrowLine(a, 1).curved).toBe(true);
    addArrowPoint(a, { x: 1, y: -0.8 });
    addArrowPoint(a, { x: 3, y: -0.8 });
    // Points go onto the curve (nearest point), in order along it.
    const xs = a.via.map((v) => v.x);
    expect(xs[0]).toBeCloseTo(1, 1);
    expect(xs[1]).toBe(2);
    expect(xs[2]).toBeCloseTo(3, 1);
    // Conditions of a curved arrow stay centred on the chord, outside the bow.
    const [above] = conditionBoxes({ ...a, above: 'hv' }, style);
    expect(above.y2).toBeLessThan(-1 * style.bondLength);
    expect((above.x1 + above.x2) / 2).toBeCloseTo(2 * style.bondLength);
  });

  it('keeps through points, handles and the equilibrium position in .csz', async () => {
    const { parseCsz, serializeCsz } = await import('../src/io/csz');
    const m = new Molecule();
    const a = m.addArrow('equilibrium', 0, 0, 4, 0, { bias: 0.25, via: [{ x: 2, y: -1, hx: 0.5, hy: 0 }] });
    const back = parseCsz(serializeCsz(m)).molecule.arrows.get(a.id)!;
    expect(back.bias).toBe(0.25);
    expect(back.via).toEqual([{ x: 2, y: -1, hx: 0.5, hy: 0 }]);
  });

  it('are built from parts: presets, own parts, reversing', () => {
    const a = { id: 1, kind: 'forward' as const, x1: 0, y1: 0, x2: 3, y2: 0 } as Arrow;
    setParts(a, { ...partsOf(a), tail: 'half', head: 'half', lines: 2 });
    expect(a.kind).toBe('equilibrium');
    expect(a.head).toBeUndefined();
    setParts(a, { ...partsOf(a), head: 'open', tail: 'open' });
    expect(partsOf(a)).toMatchObject({ head: 'open', tail: 'open', lines: 2 });
    expect(isPair(partsOf(a))).toBe(true);
    const m = new Molecule();
    const b = m.addArrow('forward', 0, 0, 2, 0, { mark: '//', line: 'dashed' });
    const r = parseCsz(serializeCsz(m)).molecule.arrows.get(b.id)!;
    expect(partsOf(r)).toMatchObject({ mark: '//', line: 'dashed', head: 'filled' });
    // Reversing keeps the place and moves the head to the other end.
    reverseArrow(b);
    expect([b.x1, b.x2]).toEqual([2, 0]);
    expect(partsOf(b)).toMatchObject({ head: 'none', tail: 'filled' });
    // Several steps: three heads.
    const st = arrowShapeSvg({ id: 2, kind: 'steps', x1: 0, y1: 0, x2: 3, y2: 0 }, style);
    expect(st.match(/<path d="[^"]*Z" fill/g)).toHaveLength(3);
    // An open head at both ends of one line: two open strokes, no filled heads.
    const open = arrowShapeSvg({ id: 3, kind: 'forward', x1: 0, y1: 0, x2: 3, y2: 0, head: 'open', tail: 'open' }, style);
    expect(open).not.toMatch(/Z" fill/);
  });
});

describe('bent arrow with one through point', () => {
  it('is a circular arc (no kink at the ends)', async () => {
    const { arrowLine } = await import('../src/render/arrows');
    for (const v of [{ x: 1, y: -0.4 }, { x: 0.6, y: 0.5 }, { x: 1, y: -1.2 }]) {
      const a = { id: 1, kind: 'forward', x1: 0, y1: 0, x2: 2, y2: 0, via: [v] } as never;
      const l = arrowLine(a, 1);
      // Circle through the three points.
      const P = [{ x: 0, y: 0 }, v, { x: 2, y: 0 }];
      const d = 2 * (P[0].x * (P[1].y - P[2].y) + P[1].x * (P[2].y - P[0].y) + P[2].x * (P[0].y - P[1].y));
      const sq = (q: { x: number; y: number }) => q.x * q.x + q.y * q.y;
      const cx = (sq(P[0]) * (P[1].y - P[2].y) + sq(P[1]) * (P[2].y - P[0].y) + sq(P[2]) * (P[0].y - P[1].y)) / d;
      const cy = (sq(P[0]) * (P[2].x - P[1].x) + sq(P[1]) * (P[0].x - P[2].x) + sq(P[2]) * (P[1].x - P[0].x)) / d;
      const r = Math.hypot(cx, cy);
      for (const q of l.pts) expect(Math.abs(Math.hypot(q.x - cx, q.y - cy) - r)).toBeLessThan(0.003 * r + 1e-3);
      expect(l.pts[0]).toEqual({ x: 0, y: 0 });
      expect(l.pts[l.pts.length - 1]).toEqual({ x: 2, y: 0 });
      // Passes through the point.
      expect(Math.min(...l.pts.map((q) => Math.hypot(q.x - v.x, q.y - v.y)))).toBeLessThan(1e-6);
    }
  });
});

describe('inserting a through point', () => {
  it('keeps the shape of a bent arrow exactly', async () => {
    const { arrowLine, addArrowPoint, distToArrow } = await import('../src/render/arrows');
    const shapes = [
      { id: 1, kind: 'forward', x1: 0, y1: 0, x2: 3, y2: 0, via: [{ x: 1.5, y: -1 }] },
      { id: 2, kind: 'forward', x1: 0, y1: 0, x2: 4, y2: 1, via: [{ x: 1, y: -1 }, { x: 3, y: 1.5 }] },
      { id: 3, kind: 'forward', x1: 0, y1: 0, x2: 3, y2: 0, via: [{ x: 1.5, y: -1, hx: 0.6, hy: 0.4 }] },
    ] as Arrow[];
    for (const a of shapes) {
      const before = arrowLine(a, 1).pts;
      const n = a.via!.length;
      for (const f of [0.2, 0.55, 0.9]) {
        const q = before[Math.round(f * (before.length - 1))];
        addArrowPoint(a, { x: q.x + 0.03, y: q.y - 0.02 });
      }
      expect(a.via!.length).toBe(n + 3);
      // Every old point of the curve is still on it.
      for (const p of before) expect(distToArrow(a, p)).toBeLessThan(0.003);
      // And it survives a .csz round trip.
      const m = new Molecule();
      m.arrows.set(a.id, a);
      const back = parseCsz(serializeCsz(m)).molecule.arrows.get(a.id)!;
      const flat = (o: unknown): number[] => (typeof o === 'number' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(flat) : []);
      expect(Object.keys(back).sort()).toEqual(Object.keys(a).sort());
      expect(back.via!.map((v) => Object.keys(v).length)).toEqual(a.via!.map((v) => Object.keys(v).length));
      flat(back).forEach((v, i) => expect(v).toBeCloseTo(flat(a)[i], 2));
    }
  });
});

describe('coloured arrows', () => {
  it('draw the arrow in its colour, the conditions black, and keep it in .csz', () => {
    const m = new Molecule();
    const a = m.addArrow('forward', 0, 0, 3, 0, { color: '#D62728', above: 'H2' });
    const svg = arrowSvg(a, style);
    expect(svg).toContain('#D62728');
    expect(svg).toMatch(/<text[^>]*fill="#000"/);
    const c = m.addCurve('pair', { x: 0, y: 1 }, { x: 1, y: 1 }, { color: '#2563eb' });
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.arrows.get(a.id)!.color).toBe('#d62728');
    expect(back.curves.get(c.id)!.color).toBe('#2563eb');
  });
});

describe('tangent handles', () => {
  it('are found on both sides of every point, and freezing keeps the shape', async () => {
    const { arrowLine, arrowControls, arrowPointAt, freezeArrowControls, distToArrow } = await import('../src/render/arrows');
    const a = { id: 1, kind: 'forward', x1: 0, y1: 0, x2: 3, y2: 0, via: [{ x: 1.5, y: -1 }] } as Arrow;
    const [c] = arrowControls(a);
    expect(arrowPointAt(a, c.out)).toEqual({ index: 0, handle: true });
    expect(arrowPointAt(a, c.in)).toEqual({ index: 0, handle: true, inHandle: true });
    const before = arrowLine(a, 1).pts;
    expect(freezeArrowControls(a)).toBe(true);
    for (const p of before) expect(distToArrow(a, p)).toBeLessThan(0.003);
    expect(a.t1 && a.t2 && a.via![0].hx !== undefined && a.via![0].ix !== undefined).toBeTruthy();
  });
});
