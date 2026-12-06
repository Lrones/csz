import { addRing } from './editor/sketch';
import { Molecule } from './model/molecule';
import { setPerspective } from './model/perspective';

/** Example structures. Haptic complexes are built directly because SMILES cannot express η bonds. */
export const SMILES_EXAMPLES: Record<string, string> = {
  cisplatin: 'N->[Pt](Cl)(Cl)<-N',
  hexaamminecobalt: 'N->[Co+3](<-N)(<-N)(<-N)(<-N)<-N',
  wilkinson: 'Cl[Rh](<-P(c1ccccc1)(c1ccccc1)c1ccccc1)(<-P(c1ccccc1)(c1ccccc1)c1ccccc1)<-P(c1ccccc1)(c1ccccc1)c1ccccc1',
  alanine: 'C[C@@H](C(=O)O)N',
  benzene: 'C1=CC=CC=C1',
  aspirin: 'CC(=O)OC1=CC=CC=C1C(=O)O',
  caffeine: 'CN1C=NC2=C1C(=O)N(C)C(=O)N2C',
  glucose: 'OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O',
};

/** Ferrocene with both Cp rings in perspective (eclipsed, front edges bold), as in textbooks. */
export function ferrocene(): Molecule {
  const m = new Molecule();
  const fe = m.addAtom('Fe', 0, 0);
  for (const y of [-1.45, 1.45]) {
    const ring = addRing(m, 5, { center: { x: 0, y } });
    setPerspective(m, m.addHaptic(fe.id, ring.map((a) => a.id)), true);
  }
  return m;
}

export function zeise(): Molecule {
  const m = new Molecule();
  const pt = m.addAtom('Pt', 0, 0, { charge: -1 });
  for (const [x, y] of [[-1.3, 0], [0, -1.3], [0, 1.3]]) m.addBond(pt.id, m.addAtom('Cl', x, y).id);
  const a = m.addAtom('C', 1.5, -0.5);
  const b = m.addAtom('C', 1.5, 0.5);
  m.addBond(a.id, b.id, 2);
  m.addHaptic(pt.id, [a.id, b.id]);
  return m;
}
