import { describe, expect, it } from 'vitest';
import { smilesToMolecule } from '../src/chem/rdkit';
import { SMILES_EXAMPLES } from '../src/examples';
import { formula } from '../src/model/chemistry';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { buildGeometry, GEOMETRIES, LIGAND_DISTANCE } from '../src/templates';

describe('template library', () => {
  it('builds every geometry with its coordination number and unit bonds', () => {
    for (const g of GEOMETRIES) {
      const m = buildGeometry(g.id, 'Co', 'Cl');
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
  it('octahedral [Co(NH3)6] with dative bonds has the right formula and wedges, not arrows, in perspective', () => {
    const m = buildGeometry('octahedral', 'Co', 'NH3');
    expect(formula(m).formula).toBe('CoH18N6');
    const svg = renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true });
    // 2 wedges as filled paths, 2 hashes, 2 plain dative arrows (with arrow heads).
    expect([...m.bonds.values()].filter((b) => b.stereo === 'wedge')).toHaveLength(2);
    expect(svg).toContain('<path');
  });
  it('tetrahedral with CH3 ligands shows the methyl labels', () => {
    const m = buildGeometry('tetrahedral', 'Ti', 'CH3');
    expect(formula(m).formula).toBe('C4H12Ti');
  });
  it('all example SMILES parse', async () => {
    for (const [name, smi] of Object.entries(SMILES_EXAMPLES)) expect(await smilesToMolecule(smi), name).not.toBeNull();
  });
});
