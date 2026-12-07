import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { chargeSpot, labelBox } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { lineUpParts } from '../src/model/layout';

const style = STYLES[0];

/** Metal with six bonds at 60° steps (as in [Fe(CN)6]4−), charge on the metal. */
function hexagonal(charge: number): Molecule {
  const m = new Molecule();
  const fe = m.addAtom('Fe', 0, 0, { charge });
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    m.addBond(fe.id, m.addAtom('Cl', Math.cos(a), Math.sin(a)).id, 1);
  }
  return m;
}

describe('charges keep clear of bonds', () => {
  it('stays at the upper right when that corner is free', () => {
    const m = new Molecule();
    const n = m.addAtom('N', 0, 0, { charge: 1 });
    m.addBond(n.id, m.addAtom('C', -1, 0).id, 1);
    expect(chargeSpot(m, n, style).angle).toBeCloseTo(-Math.PI / 4);
  });

  it('moves to a free corner when bonds block the upper right (nitro N)', () => {
    const m = new Molecule();
    const n = m.addAtom('N', 0, 0, { charge: 1 });
    m.addBond(n.id, m.addAtom('O', -0.87, -0.5).id, 1);
    m.addBond(n.id, m.addAtom('O', 0.87, -0.5).id, 2);
    m.addBond(n.id, m.addAtom('C', 0, 1).id, 1);
    expect(chargeSpot(m, n, style).angle).toBeGreaterThan(0); // a lower corner
  });

  it('a bond passing under the charge ends before it', () => {
    const m = hexagonal(-4);
    const fe = m.atom(1);
    const box = labelBox(m, fe, style)!;
    expect(box.extras?.length).toBe(1);
    const c = chargeSpot(m, fe, style).box;
    // The charge sits beside the symbol, above the horizontal bond to the right.
    expect(c.x1).toBeGreaterThan(0);
    expect(c.y2).toBeLessThan(0.1 * style.fontSize);
  });

  it('the mass number is part of the label for bond clipping', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0, { isotope: 13 });
    m.addBond(c.id, m.addAtom('C', 1, 0).id, 1);
    expect(labelBox(m, c, style)!.extras?.length).toBe(1);
  });
});

describe('ions from SMILES', () => {
  it('lines the parts up left to right with room between them', () => {
    const m = new Molecule();
    const n = m.addAtom('N', 0, 0, { charge: 1 });
    m.addBond(n.id, m.addAtom('C', 1, 0).id, 1);
    const cl = m.addAtom('Cl', 0.2, 0.1, { charge: -1 });
    lineUpParts(m, [[1, 2], [cl.id]]);
    expect(m.atom(cl.id).x).toBeGreaterThan(2.5);
    expect(m.atom(cl.id).y).toBeCloseTo(0);
  });
});

describe('mass numbers and hydrogens', () => {
  it('writes the H above or below, not left, of an atom with a mass number', async () => {
    const { hSide } = await import('../src/render/render');
    const m = new Molecule();
    const n = m.addAtom('N', 0, 0, { isotope: 15 });
    m.addBond(n.id, m.addAtom('C', 0.87, -0.5).id, 1);
    m.addBond(n.id, m.addAtom('C', 0.87, 0.5).id, 1);
    expect(['up', 'down']).toContain(hSide(m, n));
  });

  it('keeps a charge out of the ring of a ring atom', () => {
    const m = new Molecule();
    const ids = [0, 1, 2, 3, 4, 5].map((i) => m.addAtom(i === 0 ? 'N' : 'C', Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3), i === 0 ? { charge: 1 } : {}).id);
    ids.forEach((id, i) => m.addBond(id, ids[(i + 1) % 6], 1));
    // N at the right of the ring: the charge must not point left (into the ring).
    expect(Math.cos(chargeSpot(m, m.atom(ids[0]), style).angle)).toBeGreaterThan(0);
  });
});

describe('layout around mass numbers', () => {
  it('turns a terminal atom out of the mass number corner', async () => {
    const { clearMassNumbers } = await import('../src/model/layout');
    const m = new Molecule();
    const s = m.addAtom('S', 0, 0, { isotope: 35 });
    const me = m.addAtom('C', -0.87, -0.5);
    m.addBond(s.id, me.id, 1);
    m.addBond(s.id, m.addAtom('C', 0, 1).id, 1);
    clearMassNumbers(m);
    const deg = (Math.atan2(m.atom(me.id).y, m.atom(me.id).x) * 180) / Math.PI;
    expect(deg > -100 || deg < -180).toBe(true);
    expect(Math.hypot(m.atom(me.id).x, m.atom(me.id).y)).toBeCloseTo(1, 2);
  });
});
