import { describe, expect, it } from 'vitest';
import { analyse, smilesToMolecule } from '../src/chem/rdkit';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { fromMolfileV3000, toMolfileV3000 } from '../src/io/molfile';
import { SMILES_EXAMPLES } from '../src/examples';
import { formula, implicitHydrogens } from '../src/model/chemistry';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { buildGeometry, GEOMETRIES, LIGAND_DISTANCE } from '../src/templates';

describe('template library', () => {
  it('builds every geometry with its coordination number and unit bonds', () => {
    for (const g of GEOMETRIES) {
      const m = buildGeometry(g.id);
      expect(m.atoms.size, g.id).toBe(g.cn + 1);
      expect(m.bonds.size, g.id).toBe(g.cn);
      for (const b of m.bonds.values()) {
        expect(Math.hypot(m.atom(b.a).x - m.atom(b.b).x, m.atom(b.a).y - m.atom(b.b).y)).toBeCloseTo(LIGAND_DISTANCE, 6);
      }
      // No two ligands drawn on top of each other.
      const dirs = g.bonds.map(([d]) => d);
      for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) {
        const diff = Math.abs(((dirs[i] - dirs[j] + 540) % 360) - 180);
        expect(diff, `${g.id} ${dirs[i]} ${dirs[j]}`).toBeGreaterThan(25);
      }
    }
  });
  it('uses the placeholders M and L, with no hydrogens and no SMILES', async () => {
    const m = buildGeometry('octahedral');
    const els = [...m.atoms.values()].map((a) => a.el).sort().join('');
    expect(els).toBe('LLLLLLM');
    expect(formula(m).formula).toBe('');
    const r = (await analyse(m))!;
    expect(r.smiles).toBe('');
    expect(r.warning).toMatch(/placeholders/);
    const svg = renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true });
    expect(svg).toContain('>M</text>');
    expect(svg).not.toContain('<tspan>H');
  });
  it('round-trips placeholders through .csz and Molfile', () => {
    const m = buildGeometry('tetrahedral');
    const back = parseCsz(serializeCsz(m)).molecule;
    expect([...back.atoms.values()].map((a) => a.el)).toEqual([...m.atoms.values()].map((a) => a.el));
    const mf = fromMolfileV3000(toMolfileV3000(m));
    expect([...mf.atoms.values()].map((a) => a.el)).toEqual([...m.atoms.values()].map((a) => a.el));
    expect([...mf.bonds.values()].map((b) => b.stereo).sort()).toEqual([...m.bonds.values()].map((b) => b.stereo).sort());
  });
  it('all example SMILES parse', async () => {
    for (const [name, smi] of Object.entries(SMILES_EXAMPLES)) expect(await smilesToMolecule(smi), name).not.toBeNull();
  });
});

describe('free text labels', () => {
  it('any text works as an atom label: no H, no formula entry, no SMILES, round-trips', async () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const r = m.addAtom('polymer "A"', 1, 0);
    m.addBond(c.id, r.id);
    expect(implicitHydrogens(m, r)).toBe(0);
    expect(formula(m).formula).not.toMatch(/polymer/);
    const svg = renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true });
    expect(svg.replace(/<\/?tspan[^>]*>/g, '')).toContain('>polymer "A"<');
    // A terminal text label is attached at its first character, not centred on the atom.
    expect(Number(/<text x="([-\d.]+)"/.exec(svg)![1])).toBeGreaterThan(5);
    const res = await analyse(m);
    expect(res!.smiles).toBe('');
    expect(res!.warning).toMatch(/text labels/);
    const back = fromMolfileV3000(toMolfileV3000(m));
    expect([...back.atoms.values()].map((a) => a.el).sort()).toEqual(['C', 'polymer "A"']);
    const back2 = parseCsz(serializeCsz(m)).molecule;
    expect([...back2.atoms.values()].map((a) => a.el).sort()).toEqual(['C', 'polymer "A"']);
  });
});
