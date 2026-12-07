import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { hSide, hydrogenPosition, labelBox, labelPartPositions, renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { parseCsz, serializeCsz } from '../src/io/csz';

const style = STYLES[0];

/** CH3–NH–CH3 drawn flat: H goes up or down automatically. */
function amine(): { m: Molecule; n: number } {
  const m = new Molecule();
  const c1 = m.addAtom('C', -0.87, 0.5);
  const n = m.addAtom('N', 0, 0);
  const c2 = m.addAtom('C', 0.87, 0.5);
  m.addBond(c1.id, n.id);
  m.addBond(n.id, c2.id);
  return { m, n: n.id };
}

describe('H of a label placed by hand', () => {
  it('puts the H on the chosen side', () => {
    const { m, n } = amine();
    const a = m.atom(n);
    const angle = { left: 180, right: 0, up: -90, down: 90 } as const;
    for (const side of ['left', 'right', 'up', 'down'] as const) {
      a.hAngle = angle[side];
      expect(hSide(m, a)).toBe(side);
      const q = hydrogenPosition(m, a, style)!;
      if (side === 'left') expect(q.x).toBeLessThan(a.x);
      if (side === 'right') expect(q.x).toBeGreaterThan(a.x);
      if (side === 'up') expect(q.y).toBeLessThan(a.y);
      if (side === 'down') expect(q.y).toBeGreaterThan(a.y);
    }
  });

  it('keeps bonds clear of an H put where a bond comes in', () => {
    const { m, n } = amine();
    m.atom(n).hAngle = 180;
    expect(labelBox(m, m.atom(n), style)!.extras?.length).toBe(1);
    expect(renderBody(m, { style, colors: 'mono', dativeArrows: true })).toContain('>H<');
  });

  it('writes H in front of the mass number when H is on the left (H¹⁵N)', () => {
    const { m, n } = amine();
    const a = m.atom(n);
    a.hAngle = 180;
    const plain = hydrogenPosition(m, a, style)!;
    a.isotope = 15;
    expect(hydrogenPosition(m, a, style)!.x).toBeLessThan(plain.x);
  });

  it('has no H position for atoms without H in the label', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const o = m.addAtom('O', 1, 0);
    m.addBond(c.id, o.id, 2);
    expect(hydrogenPosition(m, m.atom(o.id), style)).toBeNull();
  });

  it('keeps the side in .csz files', () => {
    const { m, n } = amine();
    Object.assign(m.atom(n), { hAngle: 90, chargeAngle: 30, isoAngle: -120, charge: 1, isotope: 15 });
    const back = parseCsz(serializeCsz(m)).molecule.atom(n);
    expect([back.hAngle, back.chargeAngle, back.isoAngle]).toEqual([90, 30, -120]);
  });

  it('puts H, charge and mass number at any angle, clear of the symbol', () => {
    const { m, n } = amine();
    const a = m.atom(n);
    Object.assign(a, { charge: 1, isotope: 15 });
    for (const deg of [45, 135, -30, -150]) {
      Object.assign(a, { hAngle: deg, chargeAngle: deg + 90, isoAngle: deg - 90 });
      for (const q of labelPartPositions(m, a, style)) {
        const want = ({ H: deg, charge: deg + 90, iso: deg - 90 } as const)[q.part];
        const got = (Math.atan2(q.y - a.y, q.x - a.x) * 180) / Math.PI;
        expect(Math.abs(((got - want + 540) % 360) - 180)).toBeLessThan(1);
        // Outside the symbol: farther than half a font size.
        expect(Math.hypot(q.x - a.x, q.y - a.y) * style.bondLength).toBeGreaterThan(style.fontSize * 0.5);
      }
    }
    expect(renderBody(m, { style, colors: 'mono', dativeArrows: true })).toContain('>15<');
  });
});
