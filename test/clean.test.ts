import { describe, expect, it } from 'vitest';
import { analyse, cleanStructure, smilesToMolecule } from '../src/chem/rdkit';
import { alignRigid, components, separateParts } from '../src/model/layout';
import { Molecule } from '../src/model/molecule';

const lengths = (m: Molecule) => [...m.bonds.values()].map((b) => Math.hypot(m.atom(b.a).x - m.atom(b.b).x, m.atom(b.a).y - m.atom(b.b).y));

/** Shakes coordinates: a badly drawn copy of the molecule. */
function jitter(m: Molecule, amount = 0.45): void {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * amount;
  for (const a of m.atoms.values()) {
    a.x += rnd();
    a.y += rnd();
  }
}

describe('layout helpers', () => {
  it('aligns a rotated copy back onto the original', () => {
    const old = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }];
    const t = 1.1;
    const fresh = old.map((p) => ({ x: 5 + p.x * Math.cos(t) - p.y * Math.sin(t), y: -3 + p.x * Math.sin(t) + p.y * Math.cos(t) }));
    alignRigid(old, fresh).forEach((p, i) => {
      expect(p.x).toBeCloseTo(old[i].x, 6);
      expect(p.y).toBeCloseTo(old[i].y, 6);
    });
  });
  it('finds parts and pushes overlapping parts apart', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    m.addBond(a.id, b.id);
    const c = m.addAtom('O', 0.5, 0.2);
    const parts = components(m, m.atoms.keys());
    expect(parts).toHaveLength(2);
    separateParts(m, parts);
    expect(Math.min(Math.hypot(c.x - a.x, c.y - a.y), Math.hypot(c.x - b.x, c.y - b.y))).toBeGreaterThanOrEqual(1.2 - 1e-9);
    expect([a.x, a.y, b.x, b.y]).toEqual([0, 0, 1, 0]); // the larger part stays
  });
});

describe('clean structure', () => {
  it('restores standard bond lengths and keeps stereo (R/S, E/Z)', async () => {
    const m = (await smilesToMolecule('C/C=C/[C@H](N)C(=O)O'))!;
    const before = await analyse(m);
    jitter(m);
    expect(Math.max(...lengths(m)) - Math.min(...lengths(m))).toBeGreaterThan(0.3);
    const r = await cleanStructure(m);
    expect(r).toEqual({ cleaned: 1, skipped: 0 });
    for (const l of lengths(m)) expect(l).toBeCloseTo(1, 1);
    const after = await analyse(m);
    expect(after!.smiles).toBe(before!.smiles);
    expect([...after!.atomCip.values()]).toEqual([...before!.atomCip.values()]);
    expect([...after!.bondCip.values()]).toEqual([...before!.bondCip.values()]);
  });
  it('cleans only the selected part and leaves the rest', async () => {
    const m = (await smilesToMolecule('CCO.c1ccccc1'))!;
    jitter(m);
    const parts = components(m, m.atoms.keys());
    const small = parts.find((p) => p.length === 3)!;
    const big = parts.find((p) => p.length === 6)!;
    const bigBefore = big.map((id) => ({ ...m.atom(id) }));
    await cleanStructure(m, small);
    big.forEach((id, i) => expect(m.atom(id)).toMatchObject({ x: bigBefore[i].x, y: bigBefore[i].y }));
    const sub = m.subset(small);
    for (const l of lengths(sub)) expect(l).toBeCloseTo(1, 1);
  });
  it('leaves parts with η bonds as drawn', async () => {
    const { ferrocene } = await import('../src/examples');
    const m = ferrocene();
    const xs = [...m.atoms.values()].map((a) => a.x);
    expect(await cleanStructure(m)).toEqual({ cleaned: 0, skipped: 1 });
    expect([...m.atoms.values()].map((a) => a.x)).toEqual(xs);
  });
});
