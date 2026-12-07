import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { fromMolfileV3000, toMolfileV3000 } from '../src/io/molfile';
import { applyBondTool } from '../src/editor/sketch';
import { isOverValent, valenceMessage, valenceProblems } from '../src/model/chemistry';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

const style = STYLES[0];
const render = (m: Molecule, extra = {}) => renderBody(m, { style, colors: 'mono', dativeArrows: true, ...extra });

function chain(): { m: Molecule; bond: number } {
  const m = new Molecule();
  const a = m.addAtom('C', 0, 0);
  const b = m.addAtom('C', 1, 0);
  return { m, bond: m.addBond(a.id, b.id).id };
}

describe('wavy bonds', () => {
  it('the wavy tool sets a single bond with wavy stereo', () => {
    const { m, bond } = chain();
    const b = m.bonds.get(bond)!;
    b.order = 2;
    applyBondTool(b, 'wavy');
    expect(b).toMatchObject({ order: 1, stereo: 'wavy', kind: 'covalent' });
  });
  it('is drawn as one wavy path of whole half-waves from atom a to atom b', () => {
    const { m, bond } = chain();
    m.bonds.get(bond)!.stereo = 'wavy';
    const svg = render(m);
    const path = svg.match(/<path d="(M[^"]+)" fill="none"/);
    expect(path).not.toBeNull();
    const curves = path![1].match(/C/g)!.length;
    expect(curves).toBeGreaterThanOrEqual(4);
    // Ends on the bond axis: the last point has y = 0.
    const nums = path![1].trim().split(/[\sMC]+/).filter(Boolean).map(Number);
    expect(nums[nums.length - 1]).toBeCloseTo(0, 5);
    expect(nums[nums.length - 2]).toBeCloseTo(style.bondLength, 5);
    expect(svg).not.toMatch(/<line/);
  });
  it('round-trips through .csz and Molfile V3000 (CFG=2)', () => {
    const { m, bond } = chain();
    m.bonds.get(bond)!.stereo = 'wavy';
    expect([...parseCsz(serializeCsz(m)).molecule.bonds.values()][0].stereo).toBe('wavy');
    const mol = toMolfileV3000(m);
    expect(mol).toMatch(/CFG=2/);
    expect([...fromMolfileV3000(mol).bonds.values()][0].stereo).toBe('wavy');
  });
});

describe('valence warnings', () => {
  it('flags a pentavalent bare carbon and marks it in the editor drawing only', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    for (let i = 0; i < 5; i++) {
      const n = m.addAtom('C', Math.cos(i), Math.sin(i));
      m.addBond(c.id, n.id);
    }
    expect(isOverValent(m, c)).toBe(true);
    expect(render(m, { editor: true })).toMatch(/class="valence-warning"/);
    expect(render(m)).not.toMatch(/valence-warning/);
    const p = valenceProblems(m);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ atom: c.id, label: 'C', used: 5, max: 4 });
    expect(valenceMessage(p)).toMatch(/1 atom \(C\)/);
  });
  it('counts unpaired electrons and explicit hydrogens', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0, { hCount: 4, radical: 1 });
    expect(isOverValent(m, c)).toBe(true);
    c.radical = undefined;
    expect(isOverValent(m, c)).toBe(false);
    const n = m.addAtom('N', 2, 0, { hCount: 4 });
    expect(isOverValent(m, n)).toBe(true);
    n.charge = 1; // ammonium is fine
    expect(isOverValent(m, n)).toBe(false);
  });
  it('says nothing for a correct structure', () => {
    const { m } = chain();
    expect(valenceMessage(valenceProblems(m))).toBe('');
  });
});
