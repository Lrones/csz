import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { chargeKind } from '../src/model/chemistry';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { parseCsz, serializeCsz } from '../src/io/csz';

const render = (m: Molecule) => renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true });

/** CH3-NO2 with N+ and O−: a neutral structure. */
function nitromethane(): Molecule {
  const m = new Molecule();
  const c = m.addAtom('C', 0, 0);
  const n = m.addAtom('N', 1, 0, { charge: 1 });
  const o1 = m.addAtom('O', 1.5, -0.87);
  const o2 = m.addAtom('O', 1.5, 0.87, { charge: -1 });
  m.addBond(c.id, n.id, 1);
  m.addBond(n.id, o1.id, 2);
  m.addBond(n.id, o2.id, 1);
  return m;
}

describe('formal and ionic charges', () => {
  it('shows charges of a neutral bonded structure as formal (circled)', () => {
    const m = nitromethane();
    for (const a of m.atoms.values()) if (a.charge) expect(chargeKind(m, a)).toBe('formal');
    const svg = render(m);
    expect(svg).toContain('⊕');
    expect(svg).toContain('⊖');
  });

  it('shows free ions and charged ions as ionic (plain)', () => {
    const m = new Molecule();
    const na = m.addAtom('Na', 0, 0, { charge: 1 });
    const c = m.addAtom('C', 2, 0);
    const o = m.addAtom('O', 3, 0, { charge: -1 });
    m.addBond(c.id, o.id, 1);
    expect(chargeKind(m, na)).toBe('ionic');
    expect(chargeKind(m, o)).toBe('ionic');
    const svg = render(m);
    expect(svg).toContain('>+<');
    expect(svg).toContain('>−<');
    expect(svg).not.toContain('⊕');
  });

  it('can be set per atom and is saved', () => {
    const m = nitromethane();
    const n = [...m.atoms.values()].find((a) => a.el === 'N')!;
    n.chargeKind = 'ionic';
    expect(chargeKind(m, n)).toBe('ionic');
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.atom(n.id).chargeKind).toBe('ionic');
    expect(render(back)).toContain('>+<');
  });
});
