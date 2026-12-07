import { describe, expect, it } from 'vitest';
import { applyCollapse, compressRepeats, expandLabel, planCollapse } from '../src/chem/collapse';
import { smilesToMolecule } from '../src/chem/rdkit';
import { formula } from '../src/model/chemistry';
import type { Molecule } from '../src/model/molecule';
import { parseCsz, serializeCsz } from '../src/io/csz';

/** The atoms of a molecule from SMILES that are not in the first `keep` atoms (SMILES order). */
async function load(smiles: string): Promise<Molecule> {
  return (await smilesToMolecule(smiles))!;
}
const tail = (m: Molecule, from: number) => [...m.atoms.keys()].slice(from);

describe('collapse a substituent into a label', () => {
  it('uses a known abbreviation when the group is one (ethyl ester → CO2Et)', async () => {
    const m = await load('c1ccccc1C(=O)OCC');
    const plan = await planCollapse(m, tail(m, 6));
    expect(plan).toMatchObject({ label: 'CO2Et' });
  });

  it('finds the nitro group', async () => {
    const m = await load('c1ccccc1[N+](=O)[O-]');
    expect(await planCollapse(m, tail(m, 6))).toMatchObject({ label: 'NO2' });
  });

  it('writes a condensed label for other chains and checks it', async () => {
    const m = await load('c1ccccc1CCO');
    expect(await planCollapse(m, tail(m, 6))).toMatchObject({ label: 'CH2CH2OH' });
    const iso = await load('c1ccccc1CC(C)C');
    expect(await planCollapse(iso, tail(iso, 6))).toMatchObject({ label: 'iBu' });
    const br = await load('c1ccccc1CC(C)CO');
    expect(await planCollapse(br, tail(br, 6))).toMatchObject({ label: 'CH2CH(CH3)CH2OH' });
    const ket = await load('c1ccccc1CC(=O)C');
    expect(await planCollapse(ket, tail(ket, 6))).toMatchObject({ label: 'CH2C(=O)CH3' });
    const dec = await load('c1ccccc1CCCCCCCCCC');
    expect(await planCollapse(dec, tail(dec, 6))).toMatchObject({ label: 'CH2(CH2)_8CH3' });
  });

  it('refuses a selection that is not a substituent', async () => {
    const m = await load('c1ccccc1CCO');
    expect(await planCollapse(m, m.atoms.keys())).toHaveProperty('error');
    expect(await planCollapse(m, [0, 1, 3].map((i) => [...m.atoms.keys()][i]))).toHaveProperty('error');
  });

  it('keeps the formula and expands back to the drawing', async () => {
    const m = await load('c1ccccc1CCO');
    const before = formula(m).formula;
    const xy = tail(m, 6).map((id) => [m.atom(id).x, m.atom(id).y]);
    const plan = await planCollapse(m, tail(m, 6));
    if ('error' in plan) throw new Error(plan.error);
    applyCollapse(m, plan);
    expect(m.atoms.size).toBe(7);
    expect(formula(m).formula).toBe(before);
    // Survives saving.
    const back = parseCsz(serializeCsz(m)).molecule;
    const added = await expandLabel(back, plan.head);
    expect(added).toHaveLength(2);
    expect(formula(back).formula).toBe(before);
    const now = [plan.head, ...added].map((id) => [back.atom(id).x, back.atom(id).y]);
    for (let i = 0; i < 3; i++) {
      expect(now[i][0]).toBeCloseTo(xy[i][0], 3);
      expect(now[i][1]).toBeCloseTo(xy[i][1], 3);
    }
  });

  it('expands a typed abbreviation with its structure', async () => {
    const m = await load('c1ccccc1C');
    const me = [...m.atoms.values()].at(-1)!;
    Object.assign(me, { el: 'C', abbr: 'CO2Et' });
    const before = formula(m).formula;
    const added = await expandLabel(m, me.id);
    expect(added).toHaveLength(4);
    expect(m.atom(me.id).abbr).toBeUndefined();
    expect(formula(m).formula).toBe(before);
  });

  it('counts runs of CH2', () => {
    expect(compressRepeats('CH2CH2CH2CH2CH3')).toBe('CH2(CH2)_3CH3');
    expect(compressRepeats('CH2CH2OH')).toBe('CH2CH2OH');
  });
});
