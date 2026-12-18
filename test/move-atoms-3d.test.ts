import { describe, expect, test } from 'vitest';
import { generate3D, relaxGeometry, type Geometry3D } from '../src/chem/geometry3d';
import { carriedAtoms, screenToModel } from '../src/chem/viewer3d';
import { smilesToMolecule } from '../src/chem/rdkit';
import { Molecule } from '../src/model/molecule';
import { toOrca, toXyz, DEFAULT_SETTINGS } from '../src/io/qc-input';

const dist = (g: Geometry3D, i: number, j: number) => Math.hypot(g.atoms[i].x - g.atoms[j].x, g.atoms[i].y - g.atoms[j].y, g.atoms[i].z - g.atoms[j].z);
const clone = (g: Geometry3D): Geometry3D => ({ ...g, atoms: g.atoms.map((a) => ({ ...a })) });

/** Moves atom i and what it carries by d (Å), as the view does. */
function move(g: Geometry3D, i: number, d: [number, number, number]): number[] {
  const moved = carriedAtoms(g, i);
  for (const k of moved) {
    g.atoms[k].x += d[0];
    g.atoms[k].y += d[1];
    g.atoms[k].z += d[2];
  }
  return moved;
}

async function ferrocene(): Promise<Geometry3D> {
  const mol = new Molecule();
  const fe = mol.addAtom('Fe', 0, 0, { charge: 0 });
  for (const dy of [-1.2, 1.2]) {
    const ring = [0, 1, 2, 3, 4].map((k) => mol.addAtom('C', Math.cos((k * 2 * Math.PI) / 5), dy + 0.4 * Math.sin((k * 2 * Math.PI) / 5), { charge: 0 }));
    for (let k = 0; k < 5; k++) mol.addBond(ring[k].id, ring[(k + 1) % 5].id, k % 2 ? 1 : k === 4 ? 1 : 2);
    mol.addHaptic(fe.id, ring.map((a) => a.id));
  }
  return (await generate3D(mol)) as Geometry3D;
}

describe('moving atoms in the 3D view', () => {
  test('a screen drag follows the pointer whatever the view', () => {
    // Identity: right is +x, down is −y.
    expect(screenToModel([1, 0, 0, 0, 1, 0, 0, 0, 1], 10, 0, 10)).toEqual([1, 0, 0]);
    expect(screenToModel([1, 0, 0, 0, 1, 0, 0, 0, 1], 0, 20, 10)).toEqual([0, -2, 0]);
    // Turned 90° about y (model z points right on screen): a drag to the right moves along z.
    const c = Math.cos(Math.PI / 2);
    const rot = [c, 0, 1, 0, 1, 0, -1, 0, c];
    const [x, y, z] = screenToModel(rot, 10, 0, 10);
    expect(x).toBeCloseTo(0, 9);
    expect(y).toBeCloseTo(0, 9);
    expect(z).toBeCloseTo(1, 9);
    // The move never leaves the screen plane: no component along the view direction.
    const r = [0.36, 0.48, -0.8, -0.8, 0.6, 0, 0.48, 0.64, 0.6];
    const m = screenToModel(r, 7, -3, 5);
    expect(r[6] * m[0] + r[7] * m[1] + r[8] * m[2]).toBeCloseTo(0, 9);
  });

  test('a picked atom brings its hydrogens; an end atom moves alone', async () => {
    const g = (await generate3D((await smilesToMolecule('CCO'))!, { conformers: 1, seed: 1 })) as Geometry3D;
    const c0 = g.atoms.findIndex((a) => a.el === 'C');
    const carried = carriedAtoms(g, c0);
    expect(carried[0]).toBe(c0);
    expect(carried.filter((i) => g.atoms[i].el === 'H')).toHaveLength(3);
    const h = carried[1];
    expect(carriedAtoms(g, h)).toEqual([h]);
  });

  test('relaxing holds the moved atom exactly and repairs the rest (MMFF94s structure, UFF relax)', async () => {
    const g0 = (await generate3D((await smilesToMolecule('CCCCC(=O)OC'))!, { conformers: 3, seed: 1 })) as Geometry3D;
    expect(g0.method).toBe('MMFF94s');
    const g = clone(g0);
    const c = 2;
    move(g, c, [0.9, 0.3, -0.4]);
    const at = { ...g.atoms[c] };
    const r = await relaxGeometry(g, [c]);
    expect(r.method).toBe('UFF');
    const a = r.geometry.atoms[c];
    expect([a.x, a.y, a.z]).toEqual([at.x, at.y, at.z]);
    // Order, elements and bonds are kept; every bond has a sane length again.
    expect(r.geometry.atoms.map((x) => x.el)).toEqual(g0.atoms.map((x) => x.el));
    expect(r.geometry.bonds).toEqual(g0.bonds);
    for (const b of r.geometry.bonds) {
      const d = dist(r.geometry, b.a, b.b);
      const h = r.geometry.atoms[b.a].el === 'H' || r.geometry.atoms[b.b].el === 'H';
      expect(d).toBeGreaterThan(h ? 1.0 : 1.15);
      expect(d).toBeLessThan(h ? 1.2 : 1.6);
    }
    // The input left untouched.
    expect(g.atoms[c].x).toBe(at.x);
  });

  test('without held atoms a MMFF94s structure is relaxed with MMFF94s back to its minimum', async () => {
    const g0 = (await generate3D((await smilesToMolecule('CC(=O)Nc1ccccc1'))!, { conformers: 3, seed: 1 })) as Geometry3D;
    const g = clone(g0);
    move(g, 1, [0.3, -0.2, 0.2]);
    const r = await relaxGeometry(g, []);
    expect(r.method).toBe('MMFF94s');
    expect(r.geometry.method).toBe('MMFF94s');
    expect(r.geometry.energy).toBeLessThan(g0.energy + 2);
  });

  test('UFF typed from the 3D structure keeps a metallocene together (η rings found again)', async () => {
    const g0 = await ferrocene();
    const iFe = g0.atoms.findIndex((a) => a.el === 'Fe');
    // Unchanged geometry: relaxing changes little.
    const same = await relaxGeometry(clone(g0), []);
    expect(same.geometry.centres).toEqual(['Fe: linear']);
    expect(same.geometry.energy).toBeLessThan(g0.energy + 1);
    // Push one ring carbon away while holding the iron: it comes back to the ring.
    const g = clone(g0);
    const c = g.atoms.findIndex((a) => a.el === 'C');
    move(g, c, [0.5, 0.5, 0.5]);
    const r = await relaxGeometry(g, [iFe]);
    const fe = r.geometry.atoms[iFe];
    expect([fe.x, fe.y, fe.z]).toEqual([g0.atoms[iFe].x, g0.atoms[iFe].y, g0.atoms[iFe].z]);
    expect(dist(r.geometry, iFe, c)).toBeGreaterThan(1.9);
    expect(dist(r.geometry, iFe, c)).toBeLessThan(2.3);
  });

  test('the input files use the moved coordinates', async () => {
    const g = (await generate3D((await smilesToMolecule('O'))!, { conformers: 1, seed: 1 })) as Geometry3D;
    const h = g.atoms.findIndex((a) => a.el === 'H');
    g.atoms[h].x = 1.234567;
    expect(toXyz(g, 't')).toContain('1.234567');
    expect(toOrca(g, { ...DEFAULT_SETTINGS, charge: 0, multiplicity: 1, title: 't' })).toContain('1.234567');
  });
});
