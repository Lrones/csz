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

describe('align tool', () => {
  const deg2 = (m: Molecule, id: number) => {
    const b = m.bonds.get(id)!;
    const [p, q] = [m.atom(b.a), m.atom(b.b)];
    return (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
  };
  function chain(): { m: Molecule; bonds: number[]; ids: number[] } {
    const m = new Molecule();
    const ids = [m.addAtom('C', 0, 0).id, m.addAtom('C', 1, 0).id, m.addAtom('C', 1.9, 0.6).id];
    const bonds = [m.addBond(ids[0], ids[1]).id, m.addBond(ids[1], ids[2]).id];
    return { m, bonds, ids };
  }

  it('turns a bond to the nearest grid angle; the smaller side swings with it', async () => {
    const { alignBond } = await import('../src/editor/nudge');
    const { m, bonds, ids } = chain();
    const before = deg2(m, bonds[1]); // ≈ 33.7°
    alignBond(m, bonds[1], 15, false);
    expect(deg2(m, bonds[1])).toBeCloseTo(Math.round(before / 15) * 15, 6);
    expect(m.atom(ids[0]).x).toBe(0); // the other side stays
    expect(deg2(m, bonds[0])).toBeCloseTo(0, 9);
  });

  it('turns the whole structure with shift, and steps with the wheel', async () => {
    const { alignBond } = await import('../src/editor/nudge');
    const { m, bonds } = chain();
    const other = deg2(m, bonds[0]) - deg2(m, bonds[1]);
    alignBond(m, bonds[1], 15, true);
    expect(deg2(m, bonds[0]) - deg2(m, bonds[1])).toBeCloseTo(other, 6); // shape kept
    alignBond(m, bonds[1], 15, true, 1);
    expect(deg2(m, bonds[1])).toBeCloseTo(45, 6);
    alignBond(m, bonds[1], 15, false, -1);
    expect(deg2(m, bonds[1])).toBeCloseTo(30, 6);
  });

  it('with shift turns only the selected part when the bond lies in the selection', async () => {
    const { alignBond } = await import('../src/editor/nudge');
    const { m, bonds, ids } = chain();
    alignBond(m, bonds[1], 15, true, 0, new Set([ids[1], ids[2]]));
    const a = deg2(m, bonds[1]);
    expect(a).toBeCloseTo(Math.round(a / 15) * 15, 6);
    expect(m.atom(ids[0]).x).toBe(0); // unselected atom stays
    expect(m.atom(ids[0]).y).toBe(0);
    // A bond outside the selection: the whole structure turns as before.
    const c = chain();
    const other = deg2(c.m, c.bonds[0]) - deg2(c.m, c.bonds[1]);
    alignBond(c.m, c.bonds[1], 15, true, 0, new Set([c.ids[0]]));
    expect(deg2(c.m, c.bonds[0]) - deg2(c.m, c.bonds[1])).toBeCloseTo(other, 6);
  });
});
