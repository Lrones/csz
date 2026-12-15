import { describe, expect, test } from 'vitest';
import { generate3D, type Geometry3D } from '../src/chem/geometry3d';
import { loadRDKit, smilesToMolecule } from '../src/chem/rdkit';
import { checkSettings, DEFAULT_SETTINGS, toGaussian, toMolfile3D, toOrca, toXyz, type QcSettings } from '../src/io/qc-input';

async function geometry(smiles: string): Promise<Geometry3D> {
  return (await generate3D((await smilesToMolecule(smiles))!, { conformers: 2, seed: 1 })) as Geometry3D;
}

const settings = (s: Partial<QcSettings> = {}): QcSettings => ({ ...DEFAULT_SETTINGS, ...s });

/** Coordinates as written in an input file: element and x y z per atom line. */
function atomLines(text: string): [string, number, number, number][] {
  return text
    .split('\n')
    .map((l) => /^([A-Z][a-z]?)(?:\(Iso=\d+\))?\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)/.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => [m[1], Number(m[2]), Number(m[3]), Number(m[4])]);
}

describe('QC input files', () => {
  test('XYZ round trip: count, elements and coordinates', async () => {
    const g = await geometry('CC(=O)O');
    const text = toXyz(g, 'acetic acid');
    const lines = text.trim().split('\n');
    expect(Number(lines[0])).toBe(g.atoms.length);
    expect(lines[1]).toBe('acetic acid');
    const back = atomLines(text);
    expect(back).toHaveLength(g.atoms.length);
    back.forEach(([el, x, y, z], i) => {
      expect(el).toBe(g.atoms[i].el);
      expect(x).toBeCloseTo(g.atoms[i].x, 6);
      expect(y).toBeCloseTo(g.atoms[i].y, 6);
      expect(z).toBeCloseTo(g.atoms[i].z, 6);
    });
  });

  test('MOL 3D round trip through RDKit keeps the structure and its stereo', async () => {
    const smi = 'N[C@@H](Cc1ccccc1)C(=O)[O-].[Na+]';
    const g = await geometry(smi);
    const R = await loadRDKit();
    const back = R.get_mol(toMolfile3D(g, 'Phe'), JSON.stringify({ removeHs: true }))!;
    expect(back.get_smiles()).toBe(R.get_mol(smi)!.get_smiles());
  });

  test('Gaussian: Link 0, route, title, charge and multiplicity, coordinates, closing blank line', async () => {
    const g = await geometry('[CH3]');
    const text = toGaussian(g, settings({ program: 'gaussian', charge: 0, multiplicity: 2, solvent: 'water', title: 'methyl radical', cores: 8, memoryGB: 16 }));
    const lines = text.split('\n');
    expect(lines.slice(0, 4)).toEqual(['%nprocshared=8', '%mem=16GB', '%chk=methyl_radical.chk', '#P B3LYP/Def2SVP EmpiricalDispersion=GD3BJ Opt Freq SCRF=(SMD,Solvent=Water)']);
    expect(lines[4]).toBe('');
    expect(lines[5]).toMatch(/^methyl radical/);
    expect(lines[6]).toBe('');
    expect(lines[7]).toBe('0 2');
    expect(atomLines(text)).toHaveLength(4);
    expect(text.endsWith('\n\n')).toBe(true);
  });

  test('ORCA: ! line, %pal, %maxcore per core, SMD block, xyz block', async () => {
    const g = await geometry('O');
    const text = toOrca(g, settings({ program: 'orca', method: 'PBE0', basis: 'def2-TZVP', dispersion: 'D4', solvent: 'thf', solventModel: 'SMD', cores: 4, memoryGB: 8, job: 'opt' }));
    const lines = text.split('\n');
    expect(lines[1]).toBe('! PBE0 def2-TZVP D4 Opt CPCM(tetrahydrofuran)');
    expect(text).toContain('%pal nprocs 4 end');
    expect(text).toContain('%maxcore 1536');
    expect(text).toContain('%cpcm\n  smd true\n  SMDsolvent "tetrahydrofuran"\nend');
    expect(text).toMatch(/\* xyz 0 1\n(.+\n){3}\*\n$/);
  });

  test('ORCA composite methods have no basis set or dispersion; one core writes no %pal', async () => {
    const g = await geometry('C');
    const text = toOrca(g, settings({ method: 'r2SCAN-3c', cores: 1 }));
    expect(text.split('\n')[1]).toBe('! r2SCAN-3c Opt Freq');
    expect(text).not.toContain('%pal');
  });

  test('isotopes are written for Gaussian and ORCA', async () => {
    const g = await geometry('[2H]C([2H])([2H])Cl');
    expect(toGaussian(g, settings({ program: 'gaussian' }))).toContain('H(Iso=2)');
    expect(toOrca(g, settings())).toMatch(/H .* M = 2\.0141\d+/);
  });

  test('warnings: missing basis functions, charge and multiplicity that do not fit', async () => {
    const g = (await generate3D((await smilesToMolecule('Cl[Pd](Cl)(<-P(C)(C)C)<-P(C)(C)C'))!)) as Geometry3D;
    const w = checkSettings(g, settings({ basis: '6-31G(d)', multiplicity: 2 }));
    expect(w.join(' ')).toContain('6-31G(d) has no functions for Pd');
    expect(w.join(' ')).toContain('do not fit');
  });
});
