import { describe, expect, it } from 'vitest';
import { irBands } from '../src/chem/ir-bands';
import { smilesToMolecule } from '../src/chem/rdkit';

const ids = async (smiles: string) => (await irBands((await smilesToMolecule(smiles))!))!.map((h) => h.band.id);

describe('IR band table', () => {
  it('ethyl acetate: ester C=O, not ketone', async () => {
    const b = await ids('CCOC(C)=O');
    expect(b).toContain('co-ester');
    expect(b).not.toContain('co-ketone');
    expect(b).toContain('ch-sp3');
    expect(b).toContain('co-single');
  });

  it('benzoic acid, acetophenone, benzonitrile', async () => {
    const acid = await ids('OC(=O)c1ccccc1');
    expect(acid).toEqual(expect.arrayContaining(['oh-acid', 'co-acid', 'arom', 'ch-sp2']));
    expect(acid).not.toContain('oh');
    expect(acid).not.toContain('co-conj');
    const ketone = await ids('CC(=O)c1ccccc1');
    expect(ketone).toContain('co-conj');
    expect(ketone).not.toContain('co-ketone');
    expect(await ids('N#Cc1ccccc1')).toContain('cn');
  });

  it('amide, amine, nitro, alcohol', async () => {
    const amide = await ids('CC(=O)NC');
    expect(amide).toEqual(expect.arrayContaining(['co-amide', 'nh-amide']));
    expect(amide).not.toContain('nh');
    expect(await ids('CCN')).toContain('nh');
    expect(await ids('C[N+](=O)[O-]')).toContain('no2');
    expect(await ids('CCO')).toContain('oh');
  });

  it('matches point at atoms of the drawing', async () => {
    const m = (await smilesToMolecule('CC#N'))!;
    const hits = (await irBands(m))!;
    const cn = hits.find((h) => h.band.id === 'cn')!;
    for (const id of cn.matches[0]) expect(m.atoms.has(id)).toBe(true);
  });
});
