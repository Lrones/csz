import { describe, expect, it } from 'vitest';
import { findRelations, type Item } from '../src/chem/duplicates';
import { descriptors, smilesToMolecule, structureKeys } from '../src/chem/rdkit';
import { formula } from '../src/model/chemistry';

async function item(smiles: string): Promise<Item> {
  const m = (await smilesToMolecule(smiles))!;
  return { keys: (await structureKeys(m))!, formula: formula(m).formula };
}

describe('duplicates and tautomers', () => {
  it('finds identical structures, stereoisomers and tautomers', async () => {
    const items = await Promise.all([
      item('C[C@H](N)C(=O)O'), // 0 L-alanine
      item('N[C@@H](C)C(O)=O'), // 1 L-alanine again, written differently
      item('C[C@@H](N)C(=O)O'), // 2 D-alanine
      item('O=c1cccc[nH]1'), // 3 2-pyridone
      item('Oc1ccccn1'), // 4 2-hydroxypyridine
      item('CC(=O)CC(C)=O'), // 5 acetylacetone
      item('CC(O)=CC(C)=O'), // 6 its enol
      item('CC(C)=O'), // 7 acetone
      item('CC(O)=C'), // 8 propen-2-ol
      item('c1ccccc1'), // 9 benzene, alone
    ]);
    const groups = findRelations(items);
    const of = (rel: string) => groups.filter((g) => g.relation === rel).map((g) => g.members);
    expect(of('identical')).toEqual([[0, 1]]);
    expect(of('stereoisomers')).toEqual([[0, 1, 2]]);
    expect(of('tautomers')).toEqual([[3, 4], [5, 6]]);
    // Simple keto/enol: InChI keeps them apart, the skeleton comparison finds them.
    expect(of('skeleton')).toEqual([[7, 8]]);
    expect(groups.some((g) => g.members.includes(9))).toBe(false);
  });

  it('gives RDKit properties', async () => {
    const d = (await descriptors((await smilesToMolecule('CC(=O)Oc1ccccc1C(=O)O'))!))!;
    expect(d.tpsa).toBeCloseTo(63.6, 1);
    expect(d.logP).toBeCloseTo(1.31, 2);
    expect(d.lipinskiHbd).toBe(1);
    expect(d.lipinskiHba).toBe(4);
    expect(d.aromaticRings).toBe(1);
  });
});
