import { describe, expect, it } from 'vitest';
import { fragmentsOf } from '../src/chem/fragments';
import { smilesToMolecule } from '../src/chem/rdkit';
import { adductsFor, makeIon, monoisotopicMz, type Ion } from '../src/chem/mass-spectrum';
import type { Molecule } from '../src/model/molecule';

/** Bond between the first atom of element `a` matching `fa` and a neighbour of element `b`. */
function bondWhere(m: Molecule, test: (x: number, y: number) => boolean): number {
  for (const b of m.bonds.values()) if (test(b.a, b.b) || test(b.b, b.a)) return b.id;
  throw new Error('no such bond');
}

describe('HRMS fragments', () => {
  it('cuts ethyl benzoate at the ester bonds', async () => {
    const m = (await smilesToMolecule('CCOC(=O)c1ccccc1'))!;
    const isCarbonyl = (id: number) => m.atom(id).el === 'C' && m.bondsOf(id).some((b) => b.order === 2 && m.atom(b.a === id ? b.b : b.a).el === 'O');
    const isEsterO = (id: number) => m.atom(id).el === 'O' && m.bondsOf(id).every((b) => b.order === 1);
    const acyl = bondWhere(m, (x, y) => isCarbonyl(x) && isEsterO(y));
    const alkyl = bondWhere(m, (x, y) => isEsterO(x) && m.atom(y).el === 'C' && !isCarbonyl(y));
    const res = fragmentsOf(m, [acyl, alkyl]);
    expect(res.combinations).toBe(4);
    const formulas = res.fragments.map((f) => f.formula).sort();
    // intact C9H10O2; benzoyl C7H5O; ethoxy C2H5O; benzoate C7H5O2; ethyl C2H5; O alone.
    expect(formulas).toEqual(['C2H5', 'C2H5O', 'C7H5O', 'C7H5O2', 'C9H10O2', 'O'].sort());
    expect(res.fragments.find((f) => f.intact)!.formula).toBe('C9H10O2');
    // Benzoyl cation m/z 105.0335 (C7H5O+).
    const benzoyl = res.fragments.find((f) => f.formula === 'C7H5O')!;
    const ion = makeIon(benzoyl.composition, 0, adductsFor(0, true).find((a) => a.id === 'F+')!) as Ion;
    expect(monoisotopicMz(ion)).toBeCloseTo(105.03349, 4);
  });

  it('merges equal formulas and adds ±H variants at cleavage sites', async () => {
    const m = (await smilesToMolecule('CCOCC'))!; // diethyl ether
    const cuts = [...m.bonds.values()].filter((b) => m.atom(b.a).el === 'O' || m.atom(b.b).el === 'O').map((b) => b.id);
    const res = fragmentsOf(m, cuts);
    const ethyl = res.fragments.find((f) => f.formula === 'C2H5')!;
    expect(ethyl.places).toHaveLength(2); // both ethyl groups
    const withH = fragmentsOf(m, cuts, { hShift: true });
    expect(withH.fragments.some((f) => f.formula === 'C2H6' && f.hShift === 1)).toBe(true);
    expect(withH.fragments.some((f) => f.formula === 'C2H4' && f.hShift === -1)).toBe(true);
    // The intact molecule gets no H variants.
    expect(withH.fragments.filter((f) => f.intact)).toHaveLength(1);
  });

  it('opens a ring only when two ring bonds are cut', async () => {
    const m = (await smilesToMolecule('C1CCCCC1'))!;
    const [b1, b2] = [...m.bonds.values()];
    const one = fragmentsOf(m, [b1.id]);
    expect(one.fragments.map((f) => f.formula)).toEqual(['C6H12']);
    const two = fragmentsOf(m, [b1.id, b2.id]);
    expect(two.fragments.map((f) => f.formula).sort()).toEqual(['C5H10', 'C6H12', 'CH2'].sort());
  });

  it('keeps the charge of a charged piece', async () => {
    const m = (await smilesToMolecule('C[N+](C)(C)CC(=O)[O-]'))!; // betaine
    const cut = bondWhere(m, (x, y) => m.atom(x).el === 'N' && m.atom(y).el === 'C' && m.bondsOf(y).length === 2);
    const res = fragmentsOf(m, [cut]);
    const charges = res.fragments.filter((f) => !f.intact).map((f) => f.charge).sort();
    expect(charges).toEqual([-1, 1]);
  });
});
