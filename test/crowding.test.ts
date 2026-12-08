import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { CROWD_DISTANCE, relieveCrowding } from '../src/model/layout';

const R5 = 0.5 / Math.sin(Math.PI / 5);
const dir = (deg: number) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];

/** 2,5-Dimethylthiophen-3-yl on `from`, drawn with plain 120° angles and radial methyls. */
function thiophene(m: Molecule, from: number, bondDeg: number, step: number): number[] {
  const f = m.atom(from);
  const [bx, by] = dir(bondDeg);
  const c3 = m.addAtom('C', f.x + bx, f.y + by);
  const cx = c3.x + bx * R5;
  const cy = c3.y + by * R5;
  const th = bondDeg + 180;
  const v = (k: number) => {
    const [x, y] = dir(th + step * k);
    return m.addAtom(k === 2 ? 'S' : 'C', cx + x * R5, cy + y * R5);
  };
  const [c2, s1, c5, c4] = [v(1), v(2), v(3), v(4)];
  m.addBond(from, c3.id);
  m.addBond(c3.id, c2.id, 2);
  m.addBond(c2.id, s1.id);
  m.addBond(s1.id, c5.id);
  m.addBond(c5.id, c4.id, 2);
  m.addBond(c4.id, c3.id);
  const me = (a: { id: number; x: number; y: number }, k: number) => {
    const [x, y] = dir(th + step * k);
    m.addBond(a.id, m.addAtom('C', a.x + x, a.y + y).id);
  };
  me(c2, 1);
  me(c5, 3);
  return [c3.id, c2.id];
}

/** 1,2-Bis(2,5-dimethylthiophen-3-yl)ethanedione, both rings on the same side (cis). */
function diketone(): Molecule {
  const m = new Molecule();
  const ca = m.addAtom('C', 0, 0);
  const cb = m.addAtom('C', 1, 0);
  m.addBond(ca.id, cb.id);
  m.addBond(ca.id, m.addAtom('O', -0.5, 0.866).id, 2);
  m.addBond(cb.id, m.addAtom('O', 1.5, 0.866).id, 2);
  thiophene(m, ca.id, -120, -72);
  thiophene(m, cb.id, -60, 72);
  return m;
}

function closest(m: Molecule): number {
  const ids = [...m.atoms.keys()];
  const near = (a: number, b: number) =>
    !!m.bondBetween(a, b) || m.neighbors(a).some((n) => !!m.bondBetween(n.id, b));
  let best = Infinity;
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      if (near(ids[i], ids[j])) continue;
      const a = m.atom(ids[i]);
      const b = m.atom(ids[j]);
      best = Math.min(best, Math.hypot(a.x - b.x, a.y - b.y));
    }
  return best;
}

describe('relieveCrowding', () => {
  it('turns two crowded neighbouring thiophenes apart, sharing the turn', () => {
    const m = diketone();
    expect(closest(m)).toBeLessThan(0.5);
    expect(relieveCrowding(m, m.atoms.keys())).toBe(true);
    expect(closest(m)).toBeGreaterThan(0.9);
    // Mirror symmetry of the drawing is kept (x = 0.5): both rings turned alike.
    const xs = [...m.atoms.values()].map((a) => a.x);
    const sum = xs.reduce((s, x) => s + (x - 0.5), 0);
    expect(Math.abs(sum / xs.length)).toBeLessThan(0.1);
    // The core is not touched.
    expect(m.atom(1)).toMatchObject({ x: 0, y: 0 });
    expect(m.atom(2)).toMatchObject({ x: 1, y: 0 });
  });

  it('leaves an uncrowded drawing alone', () => {
    const m = diketone();
    relieveCrowding(m, m.atoms.keys());
    const before = JSON.stringify([...m.atoms.values()]);
    expect(relieveCrowding(m, m.atoms.keys())).toBe(false);
    expect(JSON.stringify([...m.atoms.values()])).toBe(before);
  });

  it('keeps metal centres and pinned atoms in place', () => {
    const m = new Molecule();
    const ni = m.addAtom('Ni', 0, 0);
    const cl = [0, 90, 180, 270].map((d) => m.addAtom('Cl', ...(dir(d) as [number, number])));
    for (const c of cl) m.addBond(ni.id, c.id);
    const extra = m.addAtom('Cl', 1.3, 0.3);
    m.addBond(cl[0].id, extra.id);
    const snap = JSON.stringify([...m.atoms.values()].filter((a) => a.id !== extra.id));
    relieveCrowding(m, m.atoms.keys());
    expect(JSON.stringify([...m.atoms.values()].filter((a) => a.id !== extra.id))).toBe(snap);
    expect(CROWD_DISTANCE).toBeGreaterThan(1);
  });
});

describe('relieveCrowding with flips (automatic layouts)', () => {
  it('turns a crowded cis arrangement into another conformation, keeping the 120° angles', () => {
    const m = diketone();
    const angleSum = () => {
      // Deviation of every angle at the two core carbons from 120°.
      let dev = 0;
      for (const c of [1, 2]) {
        const a = m.atom(c);
        const nb = m.neighbors(c).map((n) => Math.atan2(n.y - a.y, n.x - a.x)).sort((p, q) => p - q);
        for (let i = 0; i < nb.length; i++) {
          let d = (nb[(i + 1) % nb.length] - nb[i]) * (180 / Math.PI);
          if (d <= 0) d += 360;
          dev += Math.abs(d - 120);
        }
      }
      return dev;
    };
    expect(relieveCrowding(m, m.atoms.keys(), new Set(), 30, true)).toBe(true);
    expect(closest(m)).toBeGreaterThan(0.95);
    // At most a few degrees of bending are left for the last bit of room.
    expect(angleSum()).toBeLessThan(10);
  });
});
