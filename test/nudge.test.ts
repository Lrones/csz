import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { snapToBondGrid, swingOnBondGrid } from '../src/editor/nudge';

const deg = (c: { x: number; y: number }, p: { x: number; y: number }) => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;

function bonded(): { m: Molecule; c: number; o: number } {
  const m = new Molecule();
  const c = m.addAtom('C', 0, 0);
  const o = m.addAtom('O', 1, 0.1);
  m.addBond(c.id, o.id, 1);
  return { m, c: c.id, o: o.id };
}

describe('moving a single atom with shift', () => {
  it('snaps the bond to the angle grid and keeps the dragged length', () => {
    const { m, c, o } = bonded();
    const q = snapToBondGrid(m, o, { x: 1.5, y: 0.5 }, 15);
    const a = deg(m.atom(c), q);
    expect(Math.abs(a / 15 - Math.round(a / 15))).toBeLessThan(1e-9);
    expect(Math.hypot(q.x, q.y)).toBeCloseTo(Math.hypot(1.5, 0.5), 9);
  });

  it('swings to the next grid direction on the arrow side, keeping the bond length', () => {
    const { m, c, o } = bonded();
    const len = Math.hypot(1, 0.1);
    const down = swingOnBondGrid(m, o, { x: 0, y: 1 }, 15)!;
    expect(deg(m.atom(c), down)).toBeCloseTo(15, 6);
    expect(Math.hypot(down.x, down.y)).toBeCloseTo(len, 9);
    const up = swingOnBondGrid(m, o, { x: 0, y: -1 }, 15)!;
    expect(deg(m.atom(c), up)).toBeCloseTo(0, 6);
    // Arrow along the bond: no swing.
    expect(swingOnBondGrid(m, o, { x: 1, y: 0 }, 15)).toBeNull();
  });
});
