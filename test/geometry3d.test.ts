import { describe, expect, test } from 'vitest';
import { generate3D, chargeAndSpin, prepare, uffSetup, type Geometry3D } from '../src/chem/geometry3d';
import { loadRDKit, smilesToMolecule } from '../src/chem/rdkit';
import { Molecule } from '../src/model/molecule';

const dist = (g: Geometry3D, i: number, j: number) => Math.hypot(g.atoms[i].x - g.atoms[j].x, g.atoms[i].y - g.atoms[j].y, g.atoms[i].z - g.atoms[j].z);

/** V2000 molfile of the 3D geometry, read back by RDKit (stereo from 3D). */
function molfile3d(g: Geometry3D): string {
  const f = (v: number) => v.toFixed(4).padStart(10);
  const lines = ['', '  CSZ 3D', '', `${String(g.atoms.length).padStart(3)}${String(g.bonds.filter((b) => b.order > 0).length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`];
  for (const a of g.atoms) lines.push(`${f(a.x)}${f(a.y)}${f(a.z)} ${a.el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`);
  for (const b of g.bonds) if (b.order > 0) lines.push(`${String(b.a + 1).padStart(3)}${String(b.b + 1).padStart(3)}${String(b.order).padStart(3)}  0`);
  lines.push('M  END');
  return lines.join('\n');
}

async function canon(smiles: string): Promise<string> {
  const R = await loadRDKit();
  return R.get_mol(smiles)!.get_smiles();
}

describe('3D coordinates', () => {
  test.each(['C[C@H](N)C(=O)O', 'F/C=C/Cl', 'C[C@@H]1CCC[C@H](C)O1', 'O=C1CC[C@]2(C)C(=CC[C@@H]3[C@@H]2CC[C@]2(C)[C@@H](O)CC[C@@H]32)C1'])('MMFF94s keeps the stereochemistry of %s', async (smi) => {
    const mol = (await smilesToMolecule(smi))!;
    const g = (await generate3D(mol, { conformers: 3, seed: 1 })) as Geometry3D;
    expect(g.method).toBe('MMFF94s');
    const R = await loadRDKit();
    const back = R.get_mol(molfile3d(g), JSON.stringify({ removeHs: true }))!;
    expect(back.get_smiles()).toBe(await canon(smi));
  });

  test('cisplatin as drawn (cis): square planar, Pt–N and Pt–Cl lengths', async () => {
    const mol = new Molecule();
    const pt = mol.addAtom('Pt', 0, 0, { charge: 0 });
    for (const [el, x, y] of [['Cl', 1, 0], ['Cl', 0, 1], ['N', -1, 0], ['N', 0, -1]] as const) {
      const a = mol.addAtom(el, x, y, { charge: 0 });
      if (el === 'N') mol.addBond(a.id, pt.id, 1, { kind: 'dative' });
      else mol.addBond(pt.id, a.id, 1);
    }
    const g = (await generate3D(mol)) as Geometry3D;
    expect(g.method).toBe('UFF');
    expect(g.centres).toEqual(['Pt: square planar']);
    const iPt = g.atoms.findIndex((a) => a.el === 'Pt');
    const cl = g.atoms.map((a, i) => (a.el === 'Cl' ? i : -1)).filter((i) => i >= 0);
    const n = g.atoms.map((a, i) => (a.el === 'N' ? i : -1)).filter((i) => i >= 0);
    for (const i of cl) expect(dist(g, iPt, i)).toBeGreaterThan(2.1);
    for (const i of cl) expect(dist(g, iPt, i)).toBeLessThan(2.5);
    for (const i of n) expect(dist(g, iPt, i)).toBeGreaterThan(1.9);
    expect(g.atoms.filter((a) => a.el === 'H')).toHaveLength(6);
    // cis: Cl–Pt–Cl about 90°
    const v = (i: number) => [g.atoms[i].x - g.atoms[iPt].x, g.atoms[i].y - g.atoms[iPt].y, g.atoms[i].z - g.atoms[iPt].z];
    const [a, b] = [v(cl[0]), v(cl[1])];
    const ang = (Math.acos((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b))) * 180) / Math.PI;
    expect(Math.abs(ang - 90)).toBeLessThan(10);
  });

  test('ferrocene: metal on the axis of both rings', async () => {
    const mol = new Molecule();
    const fe = mol.addAtom('Fe', 0, 0, { charge: 0 });
    for (const dy of [-1.2, 1.2]) {
      const ring = [0, 1, 2, 3, 4].map((k) => mol.addAtom('C', Math.cos((k * 2 * Math.PI) / 5), dy + 0.4 * Math.sin((k * 2 * Math.PI) / 5), { charge: 0 }));
      for (let k = 0; k < 5; k++) mol.addBond(ring[k].id, ring[(k + 1) % 5].id, k % 2 ? 1 : k === 4 ? 1 : 2);
      mol.addHaptic(fe.id, ring.map((a) => a.id));
    }
    const g = (await generate3D(mol)) as Geometry3D;
    expect(g.method).toBe('UFF');
    expect(g.centres).toEqual(['Fe: linear']);
    expect(g.atoms.filter((a) => a.el === 'H')).toHaveLength(10);
    const iFe = g.atoms.findIndex((a) => a.el === 'Fe');
    const cs = g.atoms.map((a, i) => (a.el === 'C' ? i : -1)).filter((i) => i >= 0);
    for (const c of cs) {
      expect(dist(g, iFe, c)).toBeGreaterThan(1.9);
      expect(dist(g, iFe, c)).toBeLessThan(2.3);
    }
  });

  test('UFF gradient matches finite differences', async () => {
    const mol = (await prepare((await smilesToMolecule('C/C=C/C(=O)Nc1ccccc1[Pt](Cl)<-N'))!)) as Molecule;
    const { ff, x } = uffSetup(mol, 3);
    for (let i = 0; i < x.length; i++) x[i] += Math.sin(i * 1.7) * 0.2;
    const g = new Float64Array(x.length);
    ff.evaluate(x, g);
    const h = 1e-6;
    for (let i = 0; i < x.length; i++) {
      const keep = x[i];
      x[i] = keep + h;
      const ep = ff.energy(x);
      x[i] = keep - h;
      const em = ff.energy(x);
      x[i] = keep;
      expect(g[i]).toBeCloseTo((ep - em) / (2 * h), 2);
    }
  });

  test('charge and multiplicity', async () => {
    expect(chargeAndSpin((await smilesToMolecule('[CH3]'))!)).toMatchObject({ charge: 0, multiplicity: 2 });
    expect(chargeAndSpin((await smilesToMolecule('[NH4+]'))!)).toMatchObject({ charge: 1, multiplicity: 1 });
    expect(chargeAndSpin((await smilesToMolecule('O=O'))!)).toMatchObject({ charge: 0, multiplicity: 1 });
  });
});
