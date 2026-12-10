import { describe, expect, it } from 'vitest';
import { applyBondTool, applyStroke, addRing, combineDativeWedge, freeDirection } from '../src/editor/sketch';
import { Molecule, dist, type Point } from '../src/model/molecule';

/** Densely sampled polyline with a little hand jitter. */
function stroke(points: Point[], jitter = 0.03): Point[] {
  const out: Point[] = [];
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * jitter;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    for (let t = 0; t < 1; t += 0.05) out.push({ x: a.x + (b.x - a.x) * t + rnd(), y: a.y + (b.y - a.y) * t + rnd() });
  }
  out.push(points[points.length - 1]);
  return out;
}

const polygon = (n: number, r: number, c: Point = { x: 0, y: 0 }) =>
  Array.from({ length: n + 1 }, (_, k) => ({ x: c.x + r * Math.cos((2 * Math.PI * k) / n), y: c.y + r * Math.sin((2 * Math.PI * k) / n) }));

describe('freehand strokes', () => {
  it('a straight line is one bond of standard length, snapped to 30°', () => {
    const m = new Molecule();
    const r = applyStroke(m, stroke([{ x: 0, y: 0 }, { x: 0.9, y: -0.45 }]));
    expect(r.kind).toBe('bond');
    expect(m.atoms.size).toBe(2);
    const [a, b] = [...m.atoms.values()];
    expect(dist(a, b)).toBeCloseTo(1, 5);
    expect((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI).toBeCloseTo(-30, 5);
  });
  it('a zigzag becomes a chain with one bond per segment', () => {
    const m = new Molecule();
    const pts = [0, 1, 2, 3, 4].map((i) => ({ x: i * 0.87, y: i % 2 ? -0.5 : 0 }));
    const r = applyStroke(m, stroke(pts));
    expect(r.kind).toBe('chain');
    expect(m.atoms.size).toBe(5);
    expect(m.bonds.size).toBe(4);
  });
  it('a closed hexagon-like stroke becomes a regular six-membered ring', () => {
    const m = new Molecule();
    const r = applyStroke(m, stroke(polygon(6, 1.1, { x: 5, y: 5 })));
    expect(r.kind).toBe('ring');
    expect(m.atoms.size).toBe(6);
    expect(m.bonds.size).toBe(6);
    for (const b of m.bonds.values()) expect(dist(m.atom(b.a), m.atom(b.b))).toBeCloseTo(1, 5);
  });
  it('a closed stroke on an existing bond fuses a new ring onto it', () => {
    const m = new Molecule();
    const ring = addRing(m, 6, { center: { x: 0, y: 0 } });
    const [p, q] = [ring[1], ring[2]];
    // Hand-drawn pentagon on the p-q edge, outside the hexagon, 15 % too large.
    const scratch = new Molecule();
    const sp = scratch.addAtom('C', p.x, p.y);
    const sq = scratch.addAtom('C', q.x, q.y);
    scratch.addBond(sp.id, sq.id);
    const ideal = addRing(scratch, 5, { edge: [sp, sq], towards: { x: p.x * 3, y: p.y * 3 } });
    const c = scratch.centroid(ideal.map((a) => a.id));
    const pts = [...ideal, ideal[0]].map((a) => ({ x: c.x + (a.x - c.x) * 1.15, y: c.y + (a.y - c.y) * 1.15 }));
    const r = applyStroke(m, stroke(pts));
    expect(r.kind).toBe('ring');
    expect(m.atoms.size).toBe(6 + 3);
    expect(m.bonds.size).toBe(6 + 4);
  });
  it('a circle drawn inside a ring makes it aromatic (Kekulé)', () => {
    const m = new Molecule();
    addRing(m, 6, { center: { x: 0, y: 0 } });
    const r = applyStroke(m, stroke(polygon(16, 0.5)));
    expect(r.kind).toBe('aromatic');
    expect([...m.bonds.values()].filter((b) => b.order === 2)).toHaveLength(3);
  });
  it('drawing over a bond raises its order', () => {
    const m = new Molecule();
    applyStroke(m, stroke([{ x: 0, y: 0 }, { x: 1, y: 0 }]));
    const r = applyStroke(m, stroke([{ x: 0.05, y: 0.1 }, { x: 0.95, y: 0.1 }]));
    expect(r.kind).toBe('order');
    expect([...m.bonds.values()][0].order).toBe(2);
  });
  it('a line from a metal into a ring creates an η bond to all ring atoms', () => {
    const m = new Molecule();
    const ring = addRing(m, 5, { center: { x: 0, y: 0 } });
    const fe = m.addAtom('Fe', 0, 2);
    const r = applyStroke(m, stroke([{ x: 0, y: 2 }, { x: 0.05, y: 0.1 }]));
    expect(r.kind).toBe('haptic');
    const h = [...m.haptics.values()][0];
    expect(h.metal).toBe(fe.id);
    expect([...h.atoms].sort()).toEqual(ring.map((a) => a.id).sort());
    expect(m.bonds.size).toBe(5);
  });
  it('a line from a metal to the middle of a double bond creates an η2 bond', () => {
    const m = new Molecule();
    const c1 = m.addAtom('C', -0.5, 0);
    const c2 = m.addAtom('C', 0.5, 0);
    m.addBond(c1.id, c2.id, 2);
    const pt = m.addAtom('Pt', 0, 1.5);
    const r = applyStroke(m, stroke([{ x: 0, y: 1.5 }, { x: 0.02, y: 0.05 }]));
    expect(r.kind).toBe('haptic');
    const h = [...m.haptics.values()][0];
    expect(h.metal).toBe(pt.id);
    expect([...h.atoms].sort()).toEqual([c1.id, c2.id].sort());
    expect(m.bonds.size).toBe(1);
  });
  it('new bonds on a chain end continue the zigzag', () => {
    const m = new Molecule();
    applyStroke(m, stroke([{ x: 0, y: 0 }, { x: 0.87, y: -0.5 }]));
    const end = [...m.atoms.values()][1];
    const ang = (freeDirection(m, end) * 180) / Math.PI;
    expect(Math.round(ang)).toBe(30);
  });
});

describe('standard bond angles in freehand strokes', () => {
  const angleAt = (m: Molecule, center: number, a: number, b: number) => {
    const c = m.atom(center);
    const pa = m.atom(a);
    const pb = m.atom(b);
    const d = Math.atan2(pa.y - c.y, pa.x - c.x) - Math.atan2(pb.y - c.y, pb.x - c.x);
    return Math.round(Math.abs((Math.atan2(Math.sin(d), Math.cos(d)) * 180) / Math.PI));
  };
  it('a sloppy zigzag gets 120° bond angles everywhere', () => {
    const m = new Molecule();
    // Corners drawn at roughly 95°, 140° and 105°.
    const pts = [{ x: 0, y: 0 }, { x: 0.8, y: -0.6 }, { x: 1.4, y: 0.15 }, { x: 2.5, y: -0.25 }, { x: 2.9, y: 0.7 }];
    applyStroke(m, stroke(pts, 0.02));
    const ids = [...m.atoms.keys()];
    expect(ids).toHaveLength(5);
    for (let i = 1; i < 4; i++) expect(angleAt(m, ids[i], ids[i - 1], ids[i + 1])).toBe(120);
  });
  it('a bond drawn off an existing chain end leaves at 120°', () => {
    const m = new Molecule();
    applyStroke(m, stroke([{ x: 0, y: 0 }, { x: 1, y: 0 }]));
    const [a, b] = [...m.atoms.keys()];
    // Drawn at about 75° to the existing bond.
    applyStroke(m, stroke([{ x: 1, y: 0 }, { x: 1.25, y: -0.95 }]));
    const c = [...m.atoms.keys()][2];
    expect(angleAt(m, b, a, c)).toBe(120);
  });
  it('a nearly straight stroke stays linear (180°)', () => {
    const m = new Molecule();
    applyStroke(m, stroke([{ x: 0, y: 0 }, { x: 1, y: 0 }]));
    const [a, b] = [...m.atoms.keys()];
    applyStroke(m, stroke([{ x: 1, y: 0 }, { x: 2, y: 0.05 }]));
    const c = [...m.atoms.keys()][2];
    expect(angleAt(m, b, a, c)).toBe(180);
  });
});

describe('straight strokes by length', () => {
  const line = (len: number, deg: number) => {
    const r = (deg * Math.PI) / 180;
    return stroke([{ x: 0, y: 0 }, { x: len * Math.cos(r), y: len * Math.sin(r) }], 0.01);
  };
  it('a short stroke follows the drawn direction (15° grid, not 30°)', () => {
    const m = new Molecule();
    applyStroke(m, line(1, -44));
    const [a, b] = [...m.atoms.values()];
    expect(Math.round((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI)).toBe(-45);
  });
  it('about two bonds long: two collinear bonds (180°)', () => {
    const m = new Molecule();
    applyStroke(m, line(2.1, 10));
    const [a, b, c] = [...m.atoms.values()];
    expect(m.bonds.size).toBe(2);
    const d = Math.atan2(b.y - a.y, b.x - a.x) - Math.atan2(c.y - b.y, c.x - b.x);
    expect(Math.abs(d)).toBeLessThan(1e-9);
  });
  it('three bonds or longer: zigzag chain of matching length', () => {
    for (const len of [3, 4.2, 6]) {
      const m = new Molecule();
      applyStroke(m, line(len, 0));
      expect(m.bonds.size).toBe(Math.round(len / Math.cos(Math.PI / 6)));
      const ids = [...m.atoms.keys()];
      for (let i = 1; i < ids.length - 1; i++) {
        const [p, c, q] = [m.atom(ids[i - 1]), m.atom(ids[i]), m.atom(ids[i + 1])];
        const d = Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(q.y - c.y, q.x - c.x);
        expect(Math.round(Math.abs((Math.atan2(Math.sin(d), Math.cos(d)) * 180) / Math.PI))).toBe(120);
      }
    }
  });
});

describe('long strokes that bend', () => {
  it('keep the chain length of the straight part and follow the curve with 120° angles', () => {
    const m = new Molecule();
    // 5 bond lengths straight to the right, then a quarter circle (radius 2) bending down.
    const pts: Point[] = [];
    for (let x = 0; x <= 5; x += 0.1) pts.push({ x, y: 0 });
    for (let t = 0; t <= Math.PI / 2; t += 0.05) pts.push({ x: 5 + 2 * Math.sin(t), y: 2 - 2 * Math.cos(t) });
    const total = 5 + Math.PI;
    applyStroke(m, stroke(pts, 0.01).length ? pts : pts);
    expect(m.bonds.size).toBe(Math.round(total / Math.cos(Math.PI / 6)));
    // Bond angles are all 120°.
    const ids = [...m.atoms.keys()];
    for (let i = 1; i < ids.length - 1; i++) {
      const [p, c, q] = [m.atom(ids[i - 1]), m.atom(ids[i]), m.atom(ids[i + 1])];
      const d = Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(q.y - c.y, q.x - c.x);
      expect(Math.round(Math.abs((Math.atan2(Math.sin(d), Math.cos(d)) * 180) / Math.PI))).toBe(120);
    }
    // The straight part is not shortened: atoms reach at least x = 4 before the bend.
    const xs = [...m.atoms.values()].filter((a) => Math.abs(a.y) < 0.6).map((a) => a.x);
    expect(Math.max(...xs)).toBeGreaterThan(4);
    // And the chain ends near the end of the stroke.
    const last = m.atom(ids[ids.length - 1]);
    expect(Math.hypot(last.x - 7, last.y - 2)).toBeLessThan(1);
  });
});

describe('wedge-shaped dative bonds', () => {
  it('wedge on a dative bond keeps it dative; dative on a wedge points to its narrow end', () => {
    const m = new Molecule();
    const n = m.addAtom('N', 0, 0);
    const pt = m.addAtom('Pt', 1, 0);
    const b = m.addBond(n.id, pt.id);
    applyBondTool(b, 'dative');
    expect(combineDativeWedge(b, 'wedge')).toBe(true);
    expect([b.kind, b.stereo, b.a, b.b]).toEqual(['dative', 'wedge', n.id, pt.id]);
    const c = m.addBond(m.addAtom('Pt', 3, 0).id, m.addAtom('P', 4, 0).id);
    applyBondTool(c, 'hash');
    expect(combineDativeWedge(c, 'dative')).toBe(true);
    // The hash's narrow end (the Pt, atom a before) is now the acceptor.
    expect([c.kind, c.stereo, m.atom(c.b).el]).toEqual(['dative', 'hash', 'Pt']);
    expect(combineDativeWedge(c, 'double')).toBe(false);
  });
});

describe('freehand chain while drawing', () => {
  /** Feeds a stroke point by point like the live preview does; returns the frozen part after each step. */
  function draw(stroke: Point[]) {
    const { applyStroke: apply, freezeChain } = mod;
    const base = new Molecule();
    let frozen: ReturnType<typeof freezeChain>;
    const history: Point[][] = [];
    for (let i = 2; i <= stroke.length; i++) {
      const pts = stroke.slice(0, i);
      const copy = base.clone();
      const res = apply(copy, pts, 'single', frozen);
      frozen = freezeChain(base, copy, res, pts, frozen);
      history.push(frozen?.pts ?? []);
    }
    const final = base.clone();
    const res = apply(final, stroke, 'single', frozen);
    return { history, final, res, frozen };
  }
  let mod: typeof import('../src/editor/sketch');

  it('keeps every vertex but the last two in place', async () => {
    mod = await import('../src/editor/sketch');
    // A long wavy stroke.
    const stroke: Point[] = [];
    for (let s = 0; s <= 8; s += 0.05) stroke.push({ x: s, y: 0.6 * Math.sin(s / 1.3) });
    const { history, final, res } = draw(stroke);
    // Once a vertex is frozen it never moves, and the drawn chain contains it.
    for (let i = 1; i < history.length; i++) {
      const prev = history[i - 1];
      for (const [k, p] of prev.entries()) expect(dist(history[i][k], p)).toBeLessThan(1e-9);
    }
    const last = history[history.length - 1];
    expect(last.length).toBeGreaterThan(4);
    expect(res.kind).toBe('chain');
    for (const p of last) expect(Math.min(...[...final.atoms.values()].map((a) => dist(a, p)))).toBeLessThan(1e-9);
    // Bonds keep the standard length.
    for (const b of final.bonds.values()) expect(dist(final.atom(b.a), final.atom(b.b))).toBeCloseTo(1, 5);
  });

  it('closes a ring at the end of a long chain without moving the chain', async () => {
    mod = await import('../src/editor/sketch');
    const stroke: Point[] = [];
    for (let s = 0; s <= 4; s += 0.05) stroke.push({ x: s, y: 0 });
    // Then a loop of about a hexagon (radius 1) that returns to where it began.
    const c = { x: 4, y: -1 };
    for (let t = 0; t <= 2 * Math.PI + 0.5; t += 0.05) stroke.push({ x: c.x + Math.sin(t), y: c.y + Math.cos(t) });
    const { history, final } = draw(stroke);
    const early = history.find((h) => h.length >= 3)!;
    for (const p of early) expect(Math.min(...[...final.atoms.values()].map((a) => dist(a, p)))).toBeLessThan(1e-9);
    // A ring: more bonds than a tree would have.
    expect(final.bonds.size).toBe(final.atoms.size);
  });

  it('keeps the drawn atoms when a long stroke closes on itself', async () => {
    mod = await import('../src/editor/sketch');
    // A large loop (radius 2): the chain laid down while drawing stays, the end closes the ring.
    const stroke: Point[] = [];
    for (let t = 0; t <= 2 * Math.PI + 0.05; t += 0.03) stroke.push({ x: 2 * Math.sin(t), y: -2 * Math.cos(t) });
    const { history, final } = draw(stroke);
    const frozen = history[history.length - 1];
    expect(final.atoms.size).toBeGreaterThanOrEqual(frozen.length);
    expect(final.atoms.size).toBeGreaterThan(8);
    expect(final.bonds.size).toBe(final.atoms.size);
    for (const b of final.bonds.values()) expect(dist(final.atom(b.a), final.atom(b.b))).toBeLessThan(1.5);
  });

  it('closes a ring with the atoms drawn so far, made regular', async () => {
    mod = await import('../src/editor/sketch');
    const stroke: Point[] = [];
    for (let t = 0; t <= 2 * Math.PI + 0.05; t += 0.03) stroke.push({ x: Math.sin(t), y: -Math.cos(t) });
    const { final, frozen } = draw(stroke);
    // Every atom of the chain laid down stays; the ring is a regular polygon of bond length 1.
    expect(final.atoms.size).toBeGreaterThanOrEqual(frozen!.pts.length);
    expect(final.bonds.size).toBe(final.atoms.size);
    const at = [...final.atoms.values()];
    const c = { x: at.reduce((t, a) => t + a.x, 0) / at.length, y: at.reduce((t, a) => t + a.y, 0) / at.length };
    const r = dist(at[0], c);
    for (const a of at) expect(dist(a, c)).toBeCloseTo(r, 5);
    for (const b of final.bonds.values()) expect(dist(final.atom(b.a), final.atom(b.b))).toBeCloseTo(1, 5);
  });

  it('closes three drawn atoms into an equilateral triangle', async () => {
    mod = await import('../src/editor/sketch');
    // Three atoms drawn as a zigzag (two bonds at 120°), then a straight run back to the start.
    const P = [{ x: 0, y: 0 }, { x: 0.87, y: -0.5 }, { x: 1.73, y: 0 }, { x: 0, y: 0 }];
    const stroke: Point[] = [];
    for (let i = 0; i < P.length - 1; i++) for (let f = 0; f < 1; f += 0.05) stroke.push({ x: P[i].x + (P[i + 1].x - P[i].x) * f, y: P[i].y + (P[i + 1].y - P[i].y) * f });
    stroke.push(P[P.length - 1]);
    const { final } = draw(stroke);
    expect(final.atoms.size).toBe(3);
    expect(final.bonds.size).toBe(3);
    for (const b of final.bonds.values()) expect(dist(final.atom(b.a), final.atom(b.b))).toBeCloseTo(1, 2);
  });
});

describe('freehand chain over existing atoms', () => {
  it('a stroke over an atom bonds the chain to it and goes on from there', () => {
    const m = new Molecule();
    // An existing atom with one bond (a stub pointing up).
    const x = m.addAtom('N', 3, 0);
    const up = m.addAtom('C', 3, -1);
    m.addBond(x.id, up.id);
    const pts: Point[] = [];
    for (let s = 0; s <= 6; s += 0.05) pts.push({ x: s, y: 0.15 * Math.sin(s * 3) });
    const r = applyStroke(m, pts);
    expect(r.kind).toBe('chain');
    expect(r.atoms).toContain(x.id);
    // The N now has bonds on both sides of the stroke: the chain runs through it.
    const nb = m.neighbors(x.id).filter((a) => a.id !== up.id);
    expect(nb.length).toBe(2);
    expect(nb.some((a) => a.x < 3) && nb.some((a) => a.x > 3)).toBe(true);
    // No atom was laid on top of the N.
    for (const a of m.atoms.values()) if (a.id !== x.id) expect(dist(a, x)).toBeGreaterThan(0.6);
  });

  it('works while drawing (live preview with the frozen chain)', async () => {
    const { applyStroke: apply, freezeChain } = await import('../src/editor/sketch');
    const base = new Molecule();
    const x = base.addAtom('O', 2.6, 0.01);
    let frozen: ReturnType<typeof freezeChain>;
    const stroke: Point[] = [];
    for (let s = 0; s <= 6; s += 0.05) stroke.push({ x: s, y: 0.5 * Math.sin(s * 1.2) });
    for (let i = 2; i <= stroke.length; i++) {
      const pts = stroke.slice(0, i);
      const copy = base.clone();
      const res = apply(copy, pts, 'single', frozen);
      frozen = freezeChain(base, copy, res, pts, frozen);
    }
    const final = base.clone();
    const res = apply(final, stroke, 'single', frozen);
    expect(res.atoms).toContain(x.id);
    expect(final.neighbors(x.id).length).toBe(2);
    expect(final.atoms.size).toBeGreaterThan(5);
    for (const a of final.atoms.values()) if (a.id !== x.id) expect(dist(a, x)).toBeGreaterThan(0.6);
  });
});
