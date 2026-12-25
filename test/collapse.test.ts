import { describe, expect, it } from 'vitest';
import { applyCollapse, compressRepeats, expandLabel, planCollapse } from '../src/chem/collapse';
import { smilesToMolecule } from '../src/chem/rdkit';
import { formula } from '../src/model/chemistry';
import { Molecule } from '../src/model/molecule';
import { parseCsz, serializeCsz } from '../src/io/csz';

/** The atoms of a molecule from SMILES that are not in the first `keep` atoms (SMILES order). */
async function load(smiles: string): Promise<Molecule> {
  return (await smilesToMolecule(smiles))!;
}
const tail = (m: Molecule, from: number) => [...m.atoms.keys()].slice(from);

describe('collapse a substituent into a label', () => {
  it('uses a known abbreviation when the group is one (ethyl ester → CO2Et)', async () => {
    const m = await load('c1ccccc1C(=O)OCC');
    const plan = await planCollapse(m, tail(m, 6));
    expect(plan).toMatchObject({ label: 'CO2Et' });
  });

  it('finds the nitro group', async () => {
    const m = await load('c1ccccc1[N+](=O)[O-]');
    expect(await planCollapse(m, tail(m, 6))).toMatchObject({ label: 'NO2' });
  });

  it('writes a condensed label for other chains and checks it', async () => {
    const m = await load('c1ccccc1CCO');
    expect(await planCollapse(m, tail(m, 6))).toMatchObject({ label: 'CH2CH2OH' });
    const iso = await load('c1ccccc1CC(C)C');
    expect(await planCollapse(iso, tail(iso, 6))).toMatchObject({ label: 'iBu' });
    const br = await load('c1ccccc1CC(C)CO');
    expect(await planCollapse(br, tail(br, 6))).toMatchObject({ label: 'CH2CHMeCH2OH' });
    const ket = await load('c1ccccc1CC(=O)C');
    expect(await planCollapse(ket, tail(ket, 6))).toMatchObject({ label: 'CH2Ac' });
    const dec = await load('c1ccccc1CCCCCCCCCC');
    expect(await planCollapse(dec, tail(dec, 6))).toMatchObject({ label: 'CH2(CH2)_8CH3' });
  });

  it('refuses a selection that is not a substituent', async () => {
    const m = await load('c1ccccc1CCO');
    expect(await planCollapse(m, m.atoms.keys())).toHaveProperty('error');
    expect(await planCollapse(m, [0, 1, 3].map((i) => [...m.atoms.keys()][i]))).toHaveProperty('error');
  });

  it('keeps the formula and expands back to the drawing', async () => {
    const m = await load('c1ccccc1CCO');
    const before = formula(m).formula;
    const xy = tail(m, 6).map((id) => [m.atom(id).x, m.atom(id).y]);
    const plan = await planCollapse(m, tail(m, 6));
    if ('error' in plan) throw new Error(plan.error);
    applyCollapse(m, plan);
    expect(m.atoms.size).toBe(7);
    expect(formula(m).formula).toBe(before);
    // Survives saving.
    const back = parseCsz(serializeCsz(m)).molecule;
    const added = await expandLabel(back, plan.head);
    expect(added).toHaveLength(2);
    expect(formula(back).formula).toBe(before);
    const now = [plan.head, ...added].map((id) => [back.atom(id).x, back.atom(id).y]);
    for (let i = 0; i < 3; i++) {
      expect(now[i][0]).toBeCloseTo(xy[i][0], 3);
      expect(now[i][1]).toBeCloseTo(xy[i][1], 3);
    }
  });

  it('expands a typed abbreviation with its structure', async () => {
    const m = await load('c1ccccc1C');
    const me = [...m.atoms.values()].at(-1)!;
    Object.assign(me, { el: 'C', abbr: 'CO2Et' });
    const before = formula(m).formula;
    const added = await expandLabel(m, me.id);
    expect(added).toHaveLength(4);
    expect(m.atom(me.id).abbr).toBeUndefined();
    expect(formula(m).formula).toBe(before);
  });

  it('counts runs of CH2', () => {
    expect(compressRepeats('CH2CH2CH2CH2CH3')).toBe('CH2(CH2)_3CH3');
    expect(compressRepeats('CH2CH2OH')).toBe('CH2CH2OH');
  });
});

describe('expanding labels in metal complexes', () => {
  it('points the phenyls of an expanded PPh3 away from the metal', async () => {
    const { Molecule } = await import('../src/model/molecule');
    const m = new Molecule();
    const pt = m.addAtom('Pt', 0, 0);
    const p = m.addAtom('P', 1, 0, { abbr: 'PPh3' });
    const cl = m.addAtom('Cl', 0, -1);
    m.addBond(p.id, pt.id, 1, { kind: 'dative' });
    m.addBond(pt.id, cl.id);
    const added = await expandLabel(m, p.id);
    expect(added).toHaveLength(18);
    // The metal and its ligand atoms stay; no phenyl carbon ends up on the metal.
    expect([m.atom(pt.id).x, m.atom(p.id).x]).toEqual([0, 1]);
    for (const id of added) expect(Math.hypot(m.atom(id).x, m.atom(id).y)).toBeGreaterThan(1.0);
  });
});

describe('element colours inside labels', () => {
  it('colours O in CO2Et but not the group name', async () => {
    const { Molecule } = await import('../src/model/molecule');
    const { renderBody } = await import('../src/render/render');
    const { STYLES } = await import('../src/render/style');
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const g = m.addAtom('C', 1, 0, { abbr: 'CO2Et' });
    m.addBond(c.id, g.id);
    const svg = (colorLabel?: boolean) => {
      g.colorLabel = colorLabel;
      return renderBody(m, { style: STYLES[0], colors: 'jmol', dativeArrows: true });
    };
    // Head atom only (chosen in the atom menu); unset follows Settings (all elements by default).
    expect(svg(false)).not.toMatch(/<tspan[^>]*fill="#[^0][^"]*">O</);
    expect(svg()).toMatch(/<tspan[^>]*fill="#[^"]+">O</);
    const coloured = svg(true);
    expect(coloured).toMatch(/<tspan[^>]*fill="#[^"]+">O</);
    expect(coloured).not.toMatch(/fill="#[^0][^"]*">Et</);
  });
});

describe('group names in collapsed labels', () => {
  it('uses names and counts equal groups (CMe2Ph)', async () => {
    const m = await load('c1ccccc1OC(C)(C)c1ccccc1');
    expect(await planCollapse(m, tail(m, 7))).toMatchObject({ label: 'CMe_2Ph' });
  });

  it('keeps the label through expanding and collapsing again', async () => {
    const m = await load('c1ccccc1O');
    const o = [...m.atoms.values()].at(-1)!;
    const c = m.addAtom('C', o.x + 1, o.y, { abbr: 'CMe2Ph' });
    m.addBond(o.id, c.id);
    for (let i = 0; i < 2; i++) {
      const added = await expandLabel(m, c.id);
      const plan = await planCollapse(m, [c.id, ...added]);
      expect(plan).toMatchObject({ label: 'CMe2Ph' });
      applyCollapse(m, plan as Exclude<typeof plan, { error: string }>);
    }
  });

  it('puts tBu in parentheses so that P stays P', async () => {
    const m = await load('c1ccccc1CP(C(C)(C)C)C(C)(C)C');
    const plan = await planCollapse(m, tail(m, 7));
    expect(plan, JSON.stringify(plan)).toMatchObject({ label: 'P(tBu)_2' });
  });
});

describe('ligands on dative bonds', () => {
  it('collapses PPh3 bound to a metal by a dative bond', async () => {
    const m = await load('Cl[Rh](<-P(c1ccccc1)(c1ccccc1)c1ccccc1)(<-P(c1ccccc1)(c1ccccc1)c1ccccc1)<-P(c1ccccc1)(c1ccccc1)c1ccccc1');
    const p = [...m.atoms.values()].find((a) => a.el === 'P')!;
    const ids = new Set([p.id]);
    const todo = [p.id];
    while (todo.length) {
      const id = todo.pop()!;
      for (const n of m.neighbors(id)) if (n.el !== 'Rh' && !ids.has(n.id)) (ids.add(n.id), todo.push(n.id));
    }
    const plan = await planCollapse(m, ids);
    expect(plan).toMatchObject({ head: p.id });
    expect((plan as { label: string }).label.replace('_', '')).toBe('PPh3');
    applyCollapse(m, plan as Exclude<typeof plan, { error: string }>);
    expect(formula(m).formula).toContain('Rh');
    expect(m.bonds.size).toBeGreaterThan(0);
    expect([...m.bonds.values()].some((b) => b.kind === 'dative' && b.a === p.id)).toBe(true);
  });
});

describe('collapse a group drawn with its hydrogens as atoms', () => {
  /** An atom with `n` drawn H atoms on an ethyl group; the group comes first or last in the drawing. */
  function drawnGroup(el: string, n: number, first: boolean): { m: Molecule; ids: number[] } {
    const m = new Molecule();
    const ids: number[] = [];
    const rest = () => {
      const a = m.addAtom('C', -1, 0);
      const b = m.addAtom('C', -1.5, 0.87);
      m.addBond(a.id, b.id, 1);
      return a.id;
    };
    const group = () => {
      const c = m.addAtom(el, 0, 0);
      ids.push(c.id);
      for (let i = 0; i < n; i++) {
        const h = m.addAtom('H', Math.cos(i - 1), Math.sin(i - 1));
        m.addBond(c.id, h.id, 1);
        ids.push(h.id);
      }
      return c.id;
    };
    if (first) {
      const g = group();
      m.addBond(g, rest(), 1);
    } else {
      const r = rest();
      m.addBond(r, group(), 1);
    }
    return { m, ids };
  }

  for (const first of [true, false]) {
    it(`finds CH3, NH2, OH and SiH3 (group drawn ${first ? 'first' : 'last'})`, async () => {
      for (const [el, n, label] of [['C', 3, 'Me'], ['N', 2, 'NH2'], ['O', 1, 'OH'], ['Si', 3, 'SiH3'], ['C', 2, 'Me']] as const) {
        const { m, ids } = drawnGroup(el, n, first);
        const plan = await planCollapse(m, ids);
        expect(plan).toMatchObject({ label, head: ids[0], remove: ids.slice(1) });
      }
    });
  }

  it('keeps the formula and expands back to the drawn hydrogens', async () => {
    const { m, ids } = drawnGroup('C', 3, true);
    const before = formula(m).formula;
    const size = m.atoms.size;
    const plan = await planCollapse(m, ids);
    if ('error' in plan) throw new Error(plan.error);
    expect(m.atoms.size).toBe(size); // planning leaves the drawing alone
    applyCollapse(m, plan);
    expect(m.atoms.size).toBe(3);
    expect(formula(m).formula).toBe(before);
    const back = parseCsz(serializeCsz(m)).molecule;
    await expandLabel(back, plan.head);
    expect([...back.atoms.values()].filter((a) => a.el === 'H')).toHaveLength(3);
    expect(formula(back).formula).toBe(before);
  });

  it('accepts a methyl group with wedged hydrogens, but not a single wedged H', async () => {
    const wedge = (m: Molecule, h: number) => (m.bondsOf(h)[0].stereo = 'wedge');
    const me = drawnGroup('C', 3, true);
    wedge(me.m, me.ids[1]);
    expect(await planCollapse(me.m, me.ids)).toMatchObject({ label: 'Me' });
    const ch = drawnGroup('C', 1, true);
    for (const el of ['F', 'Cl']) {
      const x = ch.m.addAtom(el, 0, el === 'F' ? 1 : -1);
      ch.m.addBond(ch.ids[0], x.id, 1);
      ch.ids.push(x.id);
    }
    wedge(ch.m, ch.ids[1]);
    expect(await planCollapse(ch.m, ch.ids)).toHaveProperty('error');
  });

  it('collapses a longer chain drawn first, with and without drawn hydrogens', async () => {
    const m = await load('OCCc1ccccc1');
    expect(await planCollapse(m, [...m.atoms.keys()].slice(0, 3))).toMatchObject({ label: 'CH2CH2OH' });
    const o = [...m.atoms.keys()][0];
    const h = m.addAtom('H', m.atom(o).x - 1, m.atom(o).y);
    m.addBond(o, h.id, 1);
    expect(await planCollapse(m, [...[...m.atoms.keys()].slice(0, 3), h.id])).toMatchObject({ label: 'CH2CH2OH' });
  });

  it('collapses a drawn methyl group on a tertiary amine, one after the other (Leon 2026-12-25)', async () => {
    for (const methylFirst of [true, false]) {
      const m = new Molecule();
      const n = methylFirst ? null : m.addAtom('N', 0, 0);
      const methyls: number[][] = [];
      const angles = [90, 210, 330].map((d) => (d * Math.PI) / 180);
      const methyl = (t: number) => {
        const c = m.addAtom('C', Math.cos(t), Math.sin(t));
        const hs = [-1, 0, 1].map((k) => m.addAtom('H', c.x + Math.cos(t + k * 1.3), c.y + Math.sin(t + k * 1.3)));
        for (const h of hs) m.addBond(c.id, h.id, 1);
        methyls.push([c.id, ...hs.map((h) => h.id)]);
      };
      angles.forEach(methyl);
      const N = n ?? m.addAtom('N', 0, 0);
      for (const g of methyls) m.addBond(N.id, g[0], 1);
      expect(formula(m).formula).toBe('C3H9N');
      for (const g of methyls) {
        const plan = await planCollapse(m, g);
        expect(plan).toMatchObject({ label: 'Me', head: g[0] });
        if ('error' in plan) return;
        applyCollapse(m, plan);
        expect(formula(m).formula).toBe('C3H9N');
      }
      expect(m.atoms.size).toBe(4);
    }
  });
});
