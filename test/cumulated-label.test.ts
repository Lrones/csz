import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { hasLabel, renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { parseCsz, serializeCsz } from '../src/io/csz';

function isocyanate(): Molecule {
  const m = new Molecule();
  const o = m.addAtom('O', 0, 0);
  const c = m.addAtom('C', 1, 0);
  const n = m.addAtom('N', 2, 0);
  m.addBond(o.id, c.id, 2);
  m.addBond(c.id, n.id, 2);
  return m;
}

describe('carbon with two double bonds', () => {
  it('is labelled by default', () => {
    const m = isocyanate();
    renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true });
    expect(hasLabel(m, m.atom(2))).toBe(true);
  });

  it('can be switched to a bare vertex, and that survives a .csz round trip', () => {
    const m = isocyanate();
    m.atom(2).showLabel = false;
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.atom(2).showLabel).toBe(false);
    expect(hasLabel(back, back.atom(2))).toBe(false);
  });
});

describe('cumulated double bonds', () => {
  it('are drawn linear', async () => {
    const { straightenCumulated } = await import('../src/model/layout');
    const m = new Molecule();
    const o = m.addAtom('O', 0, -0.5);
    const c = m.addAtom('C', 0.87, 0);
    const n = m.addAtom('N', 1.87, 0);
    m.addBond(o.id, c.id, 2);
    m.addBond(c.id, n.id, 2);
    m.addBond(n.id, m.addAtom('C', 2.37, 0.87).id, 1);
    straightenCumulated(m);
    expect(m.atom(o.id).y).toBeCloseTo(0);
    expect(m.atom(o.id).x).toBeLessThan(0.87);
  });
});
