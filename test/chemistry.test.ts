import { describe, expect, it } from 'vitest';
import { formula, implicitHydrogens } from '../src/model/chemistry';
import { Molecule } from '../src/model/molecule';
import { addRing } from '../src/editor/sketch';

describe('implicit hydrogens', () => {
  it('follows standard valences and isoelectronic charge shifts', () => {
    const m = new Molecule();
    const n = m.addAtom('N', 0, 0, { charge: 1 });
    const o = m.addAtom('O', 1, 0, { charge: -1 });
    const c = m.addAtom('C', 2, 0, { charge: -1 });
    const b = m.addAtom('B', 3, 0, { charge: -1 });
    expect(implicitHydrogens(m, n)).toBe(4);
    expect(implicitHydrogens(m, o)).toBe(1);
    expect(implicitHydrogens(m, c)).toBe(3);
    expect(implicitHydrogens(m, b)).toBe(4);
  });
  it('uses expanded valences for P and S when needed', () => {
    const m = new Molecule();
    const s = m.addAtom('S', 0, 0);
    for (let i = 0; i < 2; i++) m.addBond(s.id, m.addAtom('O', i, 1).id, 2);
    m.addBond(s.id, m.addAtom('C', 2, 1).id);
    expect(implicitHydrogens(m, s)).toBe(1); // valence 6: CH3-S(=O)2-H
  });
  it('does not count dative bonds on the donor (H3N->Pt)', () => {
    const m = new Molecule();
    const pt = m.addAtom('Pt', 0, 0);
    const n = m.addAtom('N', 1, 0);
    m.addBond(n.id, pt.id, 1, { kind: 'dative' });
    expect(implicitHydrogens(m, n)).toBe(3);
    expect(implicitHydrogens(m, pt)).toBe(0);
  });
});

describe('formula and masses', () => {
  it('cisplatin', () => {
    const m = new Molecule();
    const pt = m.addAtom('Pt', 0, 0);
    for (const [i, el] of ['Cl', 'Cl'].entries()) m.addBond(pt.id, m.addAtom(el, 1, i).id);
    for (let i = 0; i < 2; i++) m.addBond(m.addAtom('N', -1, i).id, pt.id, 1, { kind: 'dative' });
    const f = formula(m);
    expect(f.formula).toBe('Cl2H6N2Pt');
    expect(f.mw).toBeCloseTo(300.046, 2);
    expect(f.exactMass).toBeCloseTo(298.9556, 3);
  });
  it('ferrocene drawn with η5 bonds: every Cp carbon is CH', () => {
    const m = new Molecule();
    const fe = m.addAtom('Fe', 0, 0);
    for (const y of [-1.5, 1.5]) {
      const ring = addRing(m, 5, { center: { x: 0, y } });
      m.addHaptic(fe.id, ring.map((a) => a.id));
    }
    expect(formula(m).formula).toBe('C10H10Fe');
    expect(formula(m).mw).toBeCloseTo(186.035, 2);
  });
  it('Kekulé Cp and η2-ethylene keep the right hydrogen count', () => {
    const m = new Molecule();
    const fe = m.addAtom('Fe', 0, 0);
    const ring = addRing(m, 5, { center: { x: 0, y: -1.5 } });
    m.bondBetween(ring[0].id, ring[1].id)!.order = 2;
    m.bondBetween(ring[2].id, ring[3].id)!.order = 2;
    m.addHaptic(fe.id, ring.map((a) => a.id));
    expect(formula(m).formula).toBe('C5H5Fe');
    const z = new Molecule();
    const pt = z.addAtom('Pt', 0, 1);
    const a = z.addAtom('C', 0, 0);
    const b = z.addAtom('C', 1, 0);
    z.addBond(a.id, b.id, 2);
    z.addHaptic(pt.id, [a.id, b.id]);
    expect(formula(z).formula).toBe('C2H4Pt');
  });
  it('η3-allyl gives C3H5', () => {
    const m = new Molecule();
    const pd = m.addAtom('Pd', 0, 1);
    const a = m.addAtom('C', -1, 0);
    const b = m.addAtom('C', 0, -0.5);
    const c = m.addAtom('C', 1, 0);
    m.addBond(a.id, b.id);
    m.addBond(b.id, c.id);
    m.addHaptic(pd.id, [a.id, b.id, c.id]);
    expect(formula(m).formula).toBe('C3H5Pd');
  });
  it('isotopes and charges', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0, { isotope: 13 });
    const n = m.addAtom('N', 1, 0, { charge: 1 });
    m.addBond(c.id, n.id);
    const f = formula(m);
    expect(f.formula).toBe('^13CH6N+');
    expect(f.exactMass).toBeCloseTo(13.003355 + 14.003074 + 6 * 1.007825 - 0.000549, 5);
  });
});

import { tidyMetalCentres } from '../src/model/layout';

describe('coordination centre layout', () => {
  it('puts four ligands square planar and keeps ligand fragments rigid', () => {
    const m = new Molecule();
    const pt = m.addAtom('Pt', 0, 0);
    const angles = [10, 70, 200, 250];
    for (const deg of angles) {
      const r = (deg * Math.PI) / 180;
      m.addBond(pt.id, m.addAtom('Cl', Math.cos(r) * 0.7, Math.sin(r) * 0.7).id);
    }
    tidyMetalCentres(m);
    const dirs = m.neighbors(pt.id).map((a) => Math.round((Math.atan2(a.y, a.x) * 180) / Math.PI + 360) % 360).sort((p, q) => p - q);
    const gaps = dirs.map((d, i) => (dirs[(i + 1) % 4] - d + 360) % 360);
    expect(gaps).toEqual([90, 90, 90, 90]);
    for (const a of m.neighbors(pt.id)) expect(Math.hypot(a.x, a.y)).toBeCloseTo(1.45, 5);
  });
});
