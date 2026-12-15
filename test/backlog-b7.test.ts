import { afterEach, describe, expect, it } from 'vitest';
import { placeLinkedRing, placeRingToAtom, ringRadius } from '../src/editor/place';
import { applyBondTool } from '../src/editor/sketch';
import { Molecule, dist } from '../src/model/molecule';
import { colorsWholeLabel, hasLabel, labelHydrogens, renderBody, setLabelColorDefault } from '../src/render/render';
import { formula, newAtomHCount, setAutoHydrogens } from '../src/model/chemistry';
import { STYLES } from '../src/render/style';
import { parseCdxml, toCdxml } from '../src/io/cdxml';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { parseMetalStereo, stereoShape } from '../src/chem/metal-stereo';
import { analyse, smilesToMolecule } from '../src/chem/rdkit';
import { transPair } from '../src/model/coordination';

const style = STYLES[0];

describe('ring tool drags', () => {
  it('from an atom: a ring bonded to it, standard bond lengths, in the drag direction', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const ring = placeLinkedRing(m, 6, true, a.id, { x: 3, y: 0.1 });
    expect(ring).toHaveLength(6);
    const v = ring[0];
    expect(m.bondBetween(a.id, v.id)).toBeTruthy();
    expect(dist(a, v)).toBeCloseTo(1, 6);
    expect(v.x).toBeCloseTo(1, 6);
    expect(v.y).toBeCloseTo(0, 6);
    for (let i = 0; i < 6; i++) expect(dist(ring[i], ring[(i + 1) % 6])).toBeCloseTo(1, 6);
    // Unsaturated: three double bonds.
    expect([...m.bonds.values()].filter((b) => b.order === 2)).toHaveLength(3);
  });

  it('from an empty spot onto an atom: the ring stays at the press, one vertex bonded to the atom', () => {
    const m = new Molecule();
    const t = m.addAtom('N', 4, 0);
    const ring = placeRingToAtom(m, 6, false, { x: 0, y: 0 }, t.id)!;
    expect(ring).toHaveLength(6);
    expect(ring[0].x).toBeCloseTo(ringRadius(6), 6);
    expect(ring[0].y).toBeCloseTo(0, 6);
    expect(m.bondBetween(ring[0].id, t.id)).toBeTruthy();
    // Too close for a bond: nothing.
    const n = new Molecule();
    const u = n.addAtom('C', 1.2, 0);
    expect(placeRingToAtom(n, 6, false, { x: 0, y: 0 }, u.id)).toBeNull();
  });
});

describe('bold double and triple bonds', () => {
  it('the bold tool keeps the order of a double bond; every line is bold', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    const bd = m.addBond(a.id, b.id, 2);
    applyBondTool(bd, 'bold');
    expect(bd.order).toBe(2);
    expect(bd.stereo).toBe('bold');
    const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true });
    // Two bands, each as wide as a bold single bond (rounded by half a normal line).
    const ys = [...svg.matchAll(/M[\d.-]+ ([\d.-]+) L[\d.-]+ ([\d.-]+)/g)];
    expect(ys.length).toBe(2);
  });

  it('survive .csz and CDXML (Display2 Bold) round trips', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    const c = m.addAtom('C', 2, 0);
    m.addBond(a.id, b.id, 2, { stereo: 'bold' });
    m.addBond(b.id, c.id, 3, { stereo: 'bold' });
    const back = parseCsz(serializeCsz(m)).molecule;
    expect([...back.bonds.values()].map((x) => `${x.order}${x.stereo}`)).toEqual(['2bold', '3bold']);
    const xml = toCdxml(m, { style });
    expect(xml.match(/Display2="Bold"/g)?.length).toBe(2);
    const cd = parseCdxml(xml, style);
    expect([...cd.bonds.values()].map((x) => `${x.order}${x.stereo}`).sort()).toEqual(['2bold', '3bold']);
  });
});

describe('automatic H and label colour settings', () => {
  afterEach(() => {
    setAutoHydrogens({ carbon: true, hetero: true });
    setLabelColorDefault(true);
  });

  it('auto H off: new atoms get H count 0, are drawn with their label and count no H', async () => {
    setAutoHydrogens({ carbon: false, hetero: true });
    expect(newAtomHCount('C')).toBe(0);
    expect(newAtomHCount('O')).toBeUndefined();
    expect(newAtomHCount('Fe')).toBeUndefined();
    setAutoHydrogens({ carbon: true, hetero: false });
    expect(newAtomHCount('C')).toBeUndefined();
    expect(newAtomHCount('N')).toBe(0);
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0, { hCount: 0 });
    const d = m.addAtom('C', 1, 0);
    m.addBond(c.id, d.id);
    expect(hasLabel(m, c)).toBe(true);
    expect(labelHydrogens(m, c, style)).toBe(0);
    expect(formula(m).formula).toBe('C2H3');
    const a = await analyse(m);
    expect(a!.smiles).toBe('[C]C');
  }, 60000);

  it('label colours: all elements by default, an atom can choose the head atom (kept in .csz)', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0, { abbr: 'CO2Et' });
    expect(colorsWholeLabel(a)).toBe(true);
    setLabelColorDefault(false);
    expect(colorsWholeLabel(a)).toBe(false);
    a.colorLabel = true;
    expect(colorsWholeLabel(a)).toBe(true);
    a.colorLabel = false;
    const back = parseCsz(serializeCsz(m)).molecule;
    expect([...back.atoms.values()][0].colorLabel).toBe(false);
  });
});

describe('metal stereo from SMILES (@SP, @OH)', () => {
  it('reads the neighbour order', () => {
    const [st] = parseMetalStereo('N[Pt@SP1](N)(Cl)Cl');
    expect(st).toMatchObject({ atom: 1, kind: 'SP', n: 1, neighbours: [0, 2, 3, 4] });
    expect(stereoShape(st)!.trans).toEqual([[0, 2], [1, 3]]);
    const [o] = parseMetalStereo('C1CC[Co@OH2]1(N)(N)(N)N');
    expect(o.neighbours).toHaveLength(6);
  });

  const transOf = (m: Molecule, el: string) => {
    const metal = [...m.atoms.values()].find((a) => a.el === 'Pt')!;
    const ls = m.neighbors(metal.id).filter((a) => a.el === el);
    const ang = ls.map((a) => Math.atan2(a.y - metal.y, a.x - metal.x));
    return Math.abs(Math.abs(Math.atan2(Math.sin(ang[0] - ang[1]), Math.cos(ang[0] - ang[1]))) - Math.PI) < 0.05;
  };

  it('square planar: cis and trans as written; without stereo the symmetric (trans) isomer', async () => {
    expect(transOf((await smilesToMolecule('N[Pt@SP1](N)(Cl)Cl'))!, 'Cl')).toBe(false);
    expect(transOf((await smilesToMolecule('N[Pt@SP2](N)(Cl)Cl'))!, 'Cl')).toBe(true);
    expect(transOf((await smilesToMolecule('N[Pt](N)(Cl)Cl'))!, 'Cl')).toBe(true);
  }, 60000);

  it('M(CO)4XY: the two special ligands trans', async () => {
    expect(transPair(['a', 'co', 'co', 'b', 'co', 'co'])).toEqual([0, 3]);
    expect(transPair(['co', 'co', 'co', 'co'])).toBeNull();
    const m = (await smilesToMolecule('CCN(CC)C#[Cr](I)([Rb])([Rb])([Rb])[Rb]'))!;
    const cr = [...m.atoms.values()].find((a) => a.el === 'Cr')!;
    const i = [...m.atoms.values()].find((a) => a.el === 'I')!;
    const c = m.neighbors(cr.id).find((a) => a.el === 'C')!;
    const d = Math.atan2(i.y - cr.y, i.x - cr.x) - Math.atan2(c.y - cr.y, c.x - cr.x);
    expect(Math.abs(Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) - Math.PI)).toBeLessThan(0.05);
  }, 60000);
});

describe('reference check leftovers', () => {
  it('morphinan on its Blue Book template: no atoms on top of each other, the bridge in front', async () => {
    const m = (await smilesToMolecule('C1CCC23CCNC(C2C1)Cc1ccccc31'))!;
    const atoms = [...m.atoms.values()];
    for (let i = 0; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) expect(dist(atoms[i], atoms[j])).toBeGreaterThan(0.6);
    expect([...m.bonds.values()].filter((b) => b.depth === 'front')).toHaveLength(1);
  }, 60000);

  it('a counterion goes next to the charged atom', async () => {
    const m = (await smilesToMolecule('C[n+]1ccc(cc1)C(=O)O.[Cl-]'))!;
    const n = [...m.atoms.values()].find((a) => a.el === 'N')!;
    const cl = [...m.atoms.values()].find((a) => a.el === 'Cl')!;
    expect(dist(n, cl)).toBeLessThan(3.2);
    for (const a of m.atoms.values()) if (a !== cl) expect(dist(a, cl)).toBeGreaterThan(1.1);
  }, 60000);
});

describe('ligand and small-group labels', () => {
  it('NO is the nitroso group / nitrosyl ligand (not free text), coloured N and O', async () => {
    const { findAbbreviation } = await import('../src/model/abbreviations');
    const { isOverValent } = await import('../src/model/chemistry');
    for (const l of ['NO', 'CS', 'NC', 'SCN', 'NCS', 'OCN', 'NCO', 'N3']) expect(findAbbreviation(l)?.label, l).toBe(l);
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const g = m.addAtom('N', 1, 0, { abbr: 'NO' });
    m.addBond(c.id, g.id);
    expect(isOverValent(m, g)).toBe(false);
    expect((await analyse(m))!.smiles).toBe('CN=O');
    const svg = renderBody(m, { style, colors: 'jmol', dativeArrows: true });
    expect(svg).toMatch(/fill="#[^"]+">O</);
  }, 60000);
});

describe('bold double bond ends', () => {
  it('are filled bands like a bold single bond, not round-capped lines', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    m.addBond(a.id, b.id, 2, { stereo: 'bold' });
    const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true });
    expect(svg).not.toMatch(/<line/);
    expect(svg.match(/<path d="M/g)?.length).toBe(2);
  });
});
