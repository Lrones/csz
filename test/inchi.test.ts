import { describe, expect, it } from 'vitest';
import { analyse, smilesToMolecule } from '../src/chem/rdkit';

describe('InChI', () => {
  it('gives the standard InChI and InChIKey with stereo', async () => {
    const ala = (await smilesToMolecule('C[C@@H](C(=O)O)N'))!;
    const a = (await analyse(ala))!;
    expect(a.inchi).toBe('InChI=1S/C3H7NO2/c1-2(4)3(5)6/h2H,4H2,1H3,(H,5,6)/t2-/m0/s1');
    expect(a.inchiKey).toBe('QNAYBMKLOCPYGJ-REOHCLBHSA-N');
  });
});
