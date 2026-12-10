import { describe, expect, it } from 'vitest';
import { smilesToMolecule } from '../src/chem/rdkit';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

const o = { style: STYLES[0], colors: 'mono' as const, dativeArrows: true };
const len = (m: Molecule, a: number, b: number) => Math.hypot(m.atom(a).x - m.atom(b).x, m.atom(a).y - m.atom(b).y);

describe('cages and bridged bicycles from SMILES', () => {
  it('draws adamantane in perspective with two hidden (dashed) edges', async () => {
    const m = (await smilesToMolecule('C1C2CC3CC1CC(C2)C3'))!;
    const back = [...m.bonds.values()].filter((b) => b.depth === 'back');
    expect(back.length).toBe(2);
    for (const b of m.bonds.values()) expect(len(m, b.a, b.b)).toBeGreaterThan(0.6);
    // The hidden edge crossing a front bond is drawn through a gap mask.
    expect(renderBody(m, o)).toContain('<mask id="csz-gap-');
  });

  it('draws cubane in perspective with three hidden edges at one vertex', async () => {
    const m = (await smilesToMolecule('C12C3C4C1C5C2C3C45'))!;
    const back = [...m.bonds.values()].filter((b) => b.depth === 'back');
    expect(back.length).toBe(3);
    const counts = new Map<number, number>();
    for (const b of back) for (const id of [b.a, b.b]) counts.set(id, (counts.get(id) ?? 0) + 1);
    expect(Math.max(...counts.values())).toBe(3);
  });

  it('keeps substituents of cubane off the hidden vertex', async () => {
    const m = (await smilesToMolecule('OC(=O)C12C3C4C1C5C2C3C45C(=O)O'))!;
    const back = [...m.bonds.values()].filter((b) => b.depth === 'back');
    const counts = new Map<number, number>();
    for (const b of back) for (const id of [b.a, b.b]) counts.set(id, (counts.get(id) ?? 0) + 1);
    const hiddenVertex = [...counts].find(([, n]) => n === 3)![0];
    expect(m.neighbors(hiddenVertex).length).toBe(3);
  });

  it('draws 1-azoniabicyclo[2.2.1]heptane as a hexagon with the bridge inside and the methyl straight up', async () => {
    const m = (await smilesToMolecule('C[N+]12CCC(CC1)C2'))!;
    const n = [...m.atoms.values()].find((a) => a.el === 'N')!;
    const me = m.neighbors(n.id).find((a) => m.neighbors(a.id).length === 1)!;
    expect(me.x).toBeCloseTo(n.x, 6);
    expect(me.y).toBeLessThan(n.y);
    // Six ring atoms on a regular hexagon around the bridge atom.
    const ring = [...m.atoms.values()].filter((a) => a.el === 'C' && a.id !== me.id && m.neighbors(a.id).length === 2);
    const bridge = ring.find((a) => m.neighbors(a.id).every((x) => x.id === n.id || m.neighbors(x.id).length === 3))!;
    expect(bridge).toBeTruthy();
    for (const b of m.bonds.values()) expect(len(m, b.a, b.b)).toBeGreaterThan(0.85);
  });

  it('keeps the bond depth in .csz files', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    m.addBond(a.id, b.id, 1, { depth: 'back' });
    const back = parseCsz(serializeCsz(m)).molecule;
    expect([...back.bonds.values()][0].depth).toBe('back');
  });
});

describe('camphor', () => {
  it('draws the substituted one-atom bridge on top with nothing crossing', async () => {
    const m = (await smilesToMolecule('CC1(C)C2CCC1(C)C(=O)C2'))!;
    const bridge = [...m.atoms.values()].find((a) => a.el === 'C' && m.neighbors(a.id).length === 4 && m.neighbors(a.id).filter((n) => m.neighbors(n.id).length === 1).length === 2)!;
    // Highest ring atom, its two methyls above it.
    for (const n of m.neighbors(bridge.id)) expect(n.y).toBeGreaterThanOrEqual(bridge.y - 1e-6 - (m.neighbors(n.id).length === 1 ? 2 : 0));
    expect(renderBody(m, o)).not.toContain('<mask');
  });
});

describe('crossing bonds', () => {
  it('gives the lower of two crossing bonds a gap; front beats automatic', () => {
    const m = new Molecule();
    const p = [m.addAtom('C', -1, 0), m.addAtom('C', 1, 0), m.addAtom('C', 0, -1), m.addAtom('C', 0, 1)];
    const first = m.addBond(p[0].id, p[1].id, 1, { depth: 'front' });
    m.addBond(p[2].id, p[3].id);
    const svg = renderBody(m, o);
    const masked = svg.match(/<g mask="url\(#csz-gap-\d+\)">(.*?)<\/g>/s)![1];
    // The vertical bond (drawn later, but not 'front') is the masked one.
    expect(masked).toContain(`x1="0"`);
    expect(first.depth).toBe('front');
  });

  it('cuts a crossing near the end of the upper bond straight, not at the bond end', () => {
    const m = new Molecule();
    m.addBond(m.addAtom('C', 0, 0).id, m.addAtom('C', 1, 0).id, 1, { depth: 'front' });
    m.addBond(m.addAtom('C', -0.15, -0.5).id, m.addAtom('C', 0.25, 0.5).id);
    const hole = renderBody(m, o).match(/<mask[^]*?<line x1="([-\d.]+)"[^>]*x2="([-\d.]+)"/)!;
    // The hole is centred on the crossing (x = 0.05 bond lengths), so it reaches past the atom at x = 0.
    expect(+hole[1]).toBeLessThan(0);
    expect(+hole[1] + +hole[2]).toBeCloseTo(2 * 0.05 * STYLES[0].bondLength, 1);
  });

  it('runs all bonds of a vertex that touches another bond under it', () => {
    const m = new Molecule();
    m.addBond(m.addAtom('C', 0, 0).id, m.addAtom('C', 1, 0).id, 1, { depth: 'front' });
    const v = m.addAtom('C', 0.5, -0.03);
    m.addBond(v.id, m.addAtom('C', 0, 0.8).id);
    m.addBond(v.id, m.addAtom('C', 1, 0.8).id);
    m.addBond(v.id, m.addAtom('C', 0.5, -0.9).id);
    expect(renderBody(m, o).match(/<g mask=/g)).toHaveLength(3);
  });

  it('cuts the gap along the drawn band of a one-sided double bond', () => {
    const m = new Molecule();
    const up = m.addBond(m.addAtom('C', 0, 0).id, m.addAtom('C', 1, 0).id, 2, { depth: 'front' });
    up.position = 1;
    m.addBond(m.addAtom('C', 0.5, -0.6).id, m.addAtom('C', 0.5, 0.6).id);
    const hole = renderBody(m, o).match(/<mask[^]*?<line x1="[-\d.]+" y1="([-\d.]+)"[^>]*y2="([-\d.]+)"/)!;
    // The hole's middle line lies half the bond spacing off the bond line, towards the second line.
    const k = STYLES[0].bondLength;
    expect(Math.abs(+hole[1])).toBeCloseTo((STYLES[0].bondSpacing * k) / 2, 1);
    expect(+hole[1]).toBeCloseTo(+hole[2], 3);
  });

  it('keeps bonds of two rings drawn over each other where they overlap', () => {
    const m = new Molecule();
    m.addBond(m.addAtom('C', 0, 0).id, m.addAtom('C', 1, 0).id);
    // A second bond along the first one, its atom lying on the first bond.
    m.addBond(m.addAtom('C', 0.5, 0).id, m.addAtom('C', 1.5, 0).id);
    expect(renderBody(m, o)).not.toContain('<mask');
  });

  it('leaves the corners of two rings drawn almost on top of each other uncut', () => {
    const m = new Molecule();
    const ring = (cx: number, cy: number, dbl: number[]) => {
      const ids = [...Array(6)].map((_, i) => m.addAtom('C', cx + Math.cos(((-90 + 60 * i) * Math.PI) / 180), cy + Math.sin(((-90 + 60 * i) * Math.PI) / 180)).id);
      ids.forEach((id, i) => m.addBond(id, ids[(i + 1) % 6], dbl.includes(i) ? 2 : 1));
    };
    // Two Kekulé benzenes, one edge of each lying almost on the other (vertices 0.08 apart).
    ring(0, 0, [0, 2, 4]);
    ring(-0.826, 1.43, [1, 3, 5]);
    expect(renderBody(m, { ...o, aromaticCircles: false })).not.toContain('<mask');
  });

  it('runs a vertex lying on the second line of a double bond under it, with one consistent order', () => {
    const m = new Molecule();
    const ring = (cx: number, cy: number) => {
      const ids = [...Array(6)].map((_, i) => m.addAtom('C', cx + Math.cos(((-90 + 60 * i) * Math.PI) / 180), cy + Math.sin(((-90 + 60 * i) * Math.PI) / 180)).id);
      ids.forEach((id, i) => m.addBond(id, ids[(i + 1) % 6], i % 2 === 0 ? 2 : 1));
    };
    // Two Kekulé benzenes crossing sideways: the second ring's upper left vertex lies on the
    // inner line of the first ring's upper right double bond.
    ring(0, 0);
    ring(0.97, -0.27);
    const k = STYLES[0].bondLength;
    const masked = [...renderBody(m, { ...o, aromaticCircles: false }).matchAll(/<g mask="url\(#csz-gap-\d+\)">(.*?)<\/g>/gs)].map((x) => x[1]).join('');
    // The double bond on top stays whole; both bonds of the vertex below it are cut.
    expect(masked).not.toContain(`x1="0" y1="${-k}"`);
    const vx = Math.round((0.97 - Math.cos(Math.PI / 6)) * k * 100) / 100;
    expect(masked.split(`x1="${vx}"`).length - 1 + masked.split(`x2="${vx}"`).length - 1).toBeGreaterThanOrEqual(2);
  });

  it('leaves bonds that only meet at an atom alone', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    m.addBond(a.id, m.addAtom('C', 1, 0).id);
    m.addBond(a.id, m.addAtom('C', 0, 1).id);
    expect(renderBody(m, o)).not.toContain('<mask');
  });
});
