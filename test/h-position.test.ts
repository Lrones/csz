import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { hSide, hydrogenPosition, labelBox, renderBody } from '../src/render/render';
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
    for (const side of ['left', 'right', 'up', 'down'] as const) {
      a.hPos = side;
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
    m.atom(n).hPos = 'left';
    expect(labelBox(m, m.atom(n), style)!.extras?.length).toBe(1);
    expect(renderBody(m, { style, colors: 'mono', dativeArrows: true })).toContain('>H<');
  });

  it('writes H in front of the mass number when H is on the left (H¹⁵N)', () => {
    const { m, n } = amine();
    const a = m.atom(n);
    a.hPos = 'left';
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
    m.atom(n).hPos = 'down';
    expect(parseCsz(serializeCsz(m)).molecule.atom(n).hPos).toBe('down');
  });
});
