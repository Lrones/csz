import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { drawnForm, drawnMolecule, groupBonds, modelForm, setForm, bondsIn } from '../src/model/charge-form';
import { formula, implicitHydrogens, valenceProblems } from '../src/model/chemistry';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { parseCsz, serializeCsz } from '../src/io/csz';

const render = (m: Molecule) => renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true, editor: true });

/** CH3–N⊕(=O)–O⊖ */
function nitromethane(): { m: Molecule; c: number; n: number; o2: number } {
  const m = new Molecule();
  const c = m.addAtom('C', 0, 0);
  const n = m.addAtom('N', 1, 0, { charge: 1 });
  const o1 = m.addAtom('O', 1.5, -0.87);
  const o2 = m.addAtom('O', 1.5, 0.87, { charge: -1 });
  m.addBond(c.id, n.id, 1);
  m.addBond(n.id, o1.id, 2);
  m.addBond(n.id, o2.id, 1);
  return { m, c: c.id, n: n.id, o2: o2.id };
}

/** (CH3)2S=O, DMSO in the hypervalent form. */
function dmso(): { m: Molecule; s: number; o: number } {
  const m = new Molecule();
  const s = m.addAtom('S', 0, 0);
  const c1 = m.addAtom('C', -0.87, 0.5);
  const c2 = m.addAtom('C', 0.87, 0.5);
  const o = m.addAtom('O', 0, -1);
  m.addBond(s.id, c1.id);
  m.addBond(s.id, c2.id);
  m.addBond(s.id, o.id, 2);
  return { m, s: s.id, o: o.id };
}

describe('charge-separated and double-bond forms', () => {
  it('finds the nitro group from any of its atoms or the carbon it hangs on', () => {
    const { m, c, n, o2 } = nitromethane();
    for (const id of [c, n, o2]) expect(groupBonds(m, id).map((b) => [b.a, b.b])).toEqual([[n, o2]]);
    expect(drawnForm(m, groupBonds(m, n)[0])).toBe('separated');
  });

  it('draws nitro as N(=O)=O without charges, but keeps the structure', () => {
    const { m, n } = nitromethane();
    const before = formula(m);
    setForm(m, groupBonds(m, n), 'double');
    expect(drawnForm(m, groupBonds(m, n)[0])).toBe('double');
    const d = drawnMolecule(m)!;
    expect([...d.atoms.values()].every((a) => a.charge === 0)).toBe(true);
    expect([...d.bonds.values()].filter((b) => b.order === 2)).toHaveLength(2);
    // The model is untouched: no pentavalent N, no valence warning, same formula.
    expect(m.atom(n).charge).toBe(1);
    expect(valenceProblems(m)).toEqual([]);
    expect(formula(m)).toEqual(before);
    const svg = render(m);
    expect(svg).not.toContain('⊕');
    expect(svg).not.toContain('valence-warning');
    setForm(m, groupBonds(m, n), 'separated');
    expect(drawnMolecule(m)).toBeNull();
  });

  it('draws a sulfoxide S=O as S⊕–O⊖', () => {
    const { m, s, o } = dmso();
    expect(modelForm(m, groupBonds(m, s)[0])?.form).toBe('double');
    setForm(m, groupBonds(m, o), 'separated');
    const d = drawnMolecule(m)!;
    expect(d.atom(s).charge).toBe(1);
    expect(d.atom(o).charge).toBe(-1);
    expect(d.bondBetween(s, o)!.order).toBe(1);
    expect(render(m)).toContain('⊕');
  });

  it('switches both S=O of a sulfone together', () => {
    const { m, s } = dmso();
    const o2 = m.addAtom('O', 0, 1);
    m.addBond(s, o2.id, 2);
    expect(groupBonds(m, o2.id)).toHaveLength(2);
    setForm(m, groupBonds(m, o2.id), 'separated');
    expect(drawnMolecule(m)!.atom(s).charge).toBe(2);
  });

  it('keeps the hydrogens of a ylide carbon (Me3P⊕–CH2⊖ as Me3P=CH2)', () => {
    const m = new Molecule();
    const p = m.addAtom('P', 0, 0, { charge: 1 });
    const c = m.addAtom('C', 1, 0, { charge: -1 });
    for (let i = 0; i < 3; i++) m.addBond(p.id, m.addAtom('C', -1, i - 1).id);
    m.addBond(p.id, c.id);
    expect(implicitHydrogens(m, c)).toBe(2);
    setForm(m, groupBonds(m, c.id), 'double');
    const d = drawnMolecule(m)!;
    expect(d.bondBetween(p.id, c.id)!.order).toBe(2);
    expect(implicitHydrogens(d, d.atom(c.id))).toBe(2);
  });

  it('draws an azide R–N=N⊕=N⊖ as R–N=N≡N', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const n1 = m.addAtom('N', 1, 0);
    const n2 = m.addAtom('N', 2, 0, { charge: 1 });
    const n3 = m.addAtom('N', 3, 0, { charge: -1 });
    m.addBond(c.id, n1.id);
    m.addBond(n1.id, n2.id, 2);
    m.addBond(n2.id, n3.id, 2);
    setForm(m, bondsIn(m, m.atoms.keys()), 'double');
    expect(drawnMolecule(m)!.bondBetween(n2.id, n3.id)!.order).toBe(3);
  });

  it('leaves salts, plain double bonds and thioketones alone', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const s = m.addAtom('S', 1, 0);
    m.addBond(c.id, s.id, 2);
    const na = m.addAtom('Na', 3, 0, { charge: 1 });
    const o = m.addAtom('O', 4, 0, { charge: -1 });
    m.addBond(na.id, o.id);
    expect(bondsIn(m, m.atoms.keys())).toEqual([]);
  });

  it('keeps the drawn form in .csz files', () => {
    const { m, n } = nitromethane();
    setForm(m, groupBonds(m, n), 'double');
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(drawnForm(back, groupBonds(back, n)[0])).toBe('double');
  });
});
