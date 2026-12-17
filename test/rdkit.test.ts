import { describe, expect, it } from 'vitest';
import { analyse, smilesToMolecule, loadRDKit } from '../src/chem/rdkit';
import { formula } from '../src/model/chemistry';
import { Molecule } from '../src/model/molecule';

describe('RDKit chemistry core', () => {
  it('imports SMILES with dative bonds and keeps the complex together', async () => {
    const m = (await smilesToMolecule('N->[Pt](Cl)(Cl)<-N'))!;
    expect(m).not.toBeNull();
    expect([...m.bonds.values()].filter((b) => b.kind === 'dative')).toHaveLength(2);
    expect(formula(m).formula).toBe('Cl2H6N2Pt');
  });
  it('agrees with RDKit on formula masses for organic and organometallic SMILES', async () => {
    const R = await loadRDKit();
    for (const smi of ['CC(=O)Oc1ccccc1C(=O)O', 'C[Mg]Br', '[NH4+]', 'C[C@@H](C(=O)O)N', 'N->[Co+3](<-N)(<-N)(<-N)(<-N)<-N', 'O=C=O', 'CS(=O)(=O)C']) {
      const m = (await smilesToMolecule(smi))!;
      const rd = R.get_mol(smi)!;
      const d = JSON.parse(rd.get_descriptors());
      rd.delete();
      expect(formula(m).mw, smi).toBeCloseTo(d.amw, 1); // CSZ uses the CIAAW 2021/2024 weights, RDKit older ones
      expect(formula(m).exactMass, smi).toBeCloseTo(d.exactmw, 3);
    }
  });
  it('assigns R/S from wedges and E/Z from geometry', async () => {
    const ala = (await smilesToMolecule('C[C@@H](C(=O)O)N'))!;
    const a = (await analyse(ala))!;
    expect([...a.atomCip.values()]).toEqual(['S']);
    // Mirror the drawing: flipping x inverts the wedge sense -> R.
    for (const atom of ala.atoms.values()) atom.x = -atom.x;
    expect([...(await analyse(ala))!.atomCip.values()]).toEqual(['R']);

    const m = new Molecule();
    const c = [0, 1, 2, 3].map((i) => m.addAtom('C', i * 0.87, i % 2 ? -0.5 : 0));
    m.addBond(c[0].id, c[1].id);
    m.addBond(c[1].id, c[2].id, 2);
    m.addBond(c[2].id, c[3].id);
    const e = (await analyse(m))!;
    expect([...e.bondCip.values()]).toEqual(['E']);
    expect(e.smiles).toBe('C/C=C/C');
  });
});
