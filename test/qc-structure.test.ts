import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseQcOutput } from '../src/io/qc-output';
import { molblock3D, perceiveBonds } from '../src/chem/perceive';
import { analyse, molblock3DToMolecule } from '../src/chem/rdkit';
import { formula } from '../src/model/chemistry';
import type { Atom3D } from '../src/chem/geometry3d';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/qc/${name}`, import.meta.url), 'utf8');

async function structureOf(atoms: Atom3D[], charge = 0) {
  const p = perceiveBonds(atoms, charge);
  const mol = (await molblock3DToMolecule(molblock3D(atoms, p)))!;
  return { p, mol, f: formula(mol), a: (await analyse(mol))! };
}

function ring(n: number, r: number, el: string, hR?: number): Atom3D[] {
  const out: Atom3D[] = [];
  for (let i = 0; i < n; i++) out.push({ el, x: r * Math.cos((2 * Math.PI * i) / n), y: r * Math.sin((2 * Math.PI * i) / n), z: 0 });
  if (hR) for (let i = 0; i < n; i++) out.push({ el: 'H', x: hR * Math.cos((2 * Math.PI * i) / n), y: hR * Math.sin((2 * Math.PI * i) / n), z: 0 });
  return out;
}

describe('structure from a QC geometry', () => {
  it('turns the water output into H2O', async () => {
    const out = parseQcOutput(fixture('water-gaussian.log'))!;
    const { f, a } = await structureOf(out.atoms);
    expect(f.formula).toBe('H2O');
    expect(a.smiles).toBe('O');
  });

  it('finds the Kekulé structure of benzene', async () => {
    const { f, a, p } = await structureOf(ring(6, 1.39, 'C', 2.48));
    expect(p.bonds.filter((b) => b.order === 2)).toHaveLength(3);
    expect(f.formula).toBe('C6H6');
    expect(a.smiles).toBe('c1ccccc1');
  });

  it('takes the configuration from 3D', async () => {
    const atoms: Atom3D[] = [
      { el: 'C', x: 0, y: 0, z: 0 },
      { el: 'H', x: 0, y: 0, z: 1.09 },
      { el: 'F', x: 1.3, y: 0, z: -0.46 },
      { el: 'Cl', x: -0.85, y: 1.5, z: -0.6 },
      { el: 'Br', x: -0.95, y: -1.65, z: -0.65 },
    ];
    const { a } = await structureOf(atoms);
    expect([...a.atomCip.values()]).toEqual(['S']);
    // Mirror image.
    const { a: b } = await structureOf(atoms.map((x) => ({ ...x, z: -x.z })));
    expect([...b.atomCip.values()]).toEqual(['R']);
  });

  it('gives nitromethane N+ and O−', async () => {
    const atoms: Atom3D[] = [
      { el: 'C', x: 0, y: 0, z: 0 },
      { el: 'N', x: 1.49, y: 0, z: 0 },
      { el: 'O', x: 2.09, y: 1.07, z: 0 },
      { el: 'O', x: 2.09, y: -1.07, z: 0 },
      { el: 'H', x: -0.36, y: 1.03, z: 0 },
      { el: 'H', x: -0.36, y: -0.51, z: 0.89 },
      { el: 'H', x: -0.36, y: -0.51, z: -0.89 },
    ];
    const { a, p } = await structureOf(atoms);
    expect(p.chargeMismatch).toBe(false);
    expect(a.smiles).toBe('C[N+](=O)[O-]');
  });

  it('reads nickel tetracarbonyl with dative carbonyls', async () => {
    const d = 1.84;
    const t = 1 / Math.sqrt(3);
    const dirs = [
      [1, 1, 1],
      [1, -1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
    ];
    const atoms: Atom3D[] = [{ el: 'Ni', x: 0, y: 0, z: 0 }];
    for (const [x, y, z] of dirs) atoms.push({ el: 'C', x: x * t * d, y: y * t * d, z: z * t * d });
    for (const [x, y, z] of dirs) atoms.push({ el: 'O', x: x * t * (d + 1.15), y: y * t * (d + 1.15), z: z * t * (d + 1.15) });
    const { p, f } = await structureOf(atoms);
    expect(p.bonds.filter((b) => b.order === 3)).toHaveLength(4);
    expect(p.bonds.filter((b) => b.dative)).toHaveLength(4);
    expect(f.formula).toBe('C4NiO4');
    expect(f.charge).toBe(0);
    expect(p.charges.filter((c) => c).sort()).toEqual([-1, -1, -1, -1, 1, 1, 1, 1]);
  });
});
