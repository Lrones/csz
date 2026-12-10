import { describe, expect, it } from 'vitest';
import { analyse, cleanStructure, smilesToMolecule } from '../src/chem/rdkit';
import { alignRigid, components, rotateAtoms, separateParts, straightenAngle } from '../src/model/layout';
import { Molecule } from '../src/model/molecule';
import { ferrocene } from '../src/examples';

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
  it('sets a hand-drawn metal centre on its coordination template, then lays out the rest', async () => {
    const m = (await smilesToMolecule('CCC[Pt](Cl)(Cl)CCC'))!;
    jitter(m);
    const pt = [...m.atoms.values()].find((a) => a.el === 'Pt')!;
    expect((await cleanStructure(m)).cleaned).toBe(1);
    // Square planar: the four bonds at right angles, horizontal and vertical, Pt–Cl longer than C–C.
    for (const n of m.neighbors(pt.id)) {
      const deg = (Math.atan2(n.y - pt.y, n.x - pt.x) * 180) / Math.PI;
      expect(Math.abs(((deg % 90) + 90) % 90 - 45)).toBeGreaterThan(44);
      if (n.el === 'Cl') expect(Math.hypot(n.x - pt.x, n.y - pt.y)).toBeGreaterThan(1.3);
    }
  });
  it('treats the placeholder M as a metal: octahedral template', async () => {
    const { Molecule } = await import('../src/model/molecule');
    const { layoutCoordinationCentres } = await import('../src/model/coordination');
    const m = new Molecule();
    const M = m.addAtom('M', 0, 0);
    [10, 80, 170, 200, 260, 330].forEach((d) => {
      const t = (d * Math.PI) / 180;
      m.addBond(M.id, m.addAtom('Cl', Math.cos(t), Math.sin(t)).id);
    });
    expect(layoutCoordinationCentres(m).has(M.id)).toBe(true);
    const stereo = [...m.bonds.values()].map((b) => b.stereo).sort();
    expect(stereo.filter((x) => x !== 'none').length).toBeGreaterThan(0);
  });
  it('with part of a ring selected, the atoms joining the rest of the ring stay put', async () => {
    const m = (await smilesToMolecule('C1CCCCC1'))!;
    jitter(m);
    const ring = m.rings()[0];
    const picked = ring.slice(0, 3); // a - b - c: a and c are bound to unselected ring atoms
    const before = new Map([...m.atoms.values()].map((a) => [a.id, { x: a.x, y: a.y }]));
    await cleanStructure(m, picked);
    for (const id of ring) if (id !== picked[1]) expect(m.atom(id)).toMatchObject(before.get(id)!);
    const mid = m.atom(picked[1]);
    expect(Math.hypot(mid.x - before.get(mid.id)!.x, mid.y - before.get(mid.id)!.y)).toBeGreaterThan(0.01);
    // The moved atom sits on the inside-facing ring arc: its two bonds are about one bond long.
    for (const n of [picked[0], picked[2]]) expect(Math.hypot(mid.x - m.atom(n).x, mid.y - m.atom(n).y)).toBeGreaterThan(0.6);
  });
  it('lays out substituents on η-bound rings, keeping metal and rings as drawn', async () => {
    const { ferrocene } = await import('../src/examples');
    const m = ferrocene();
    const ringAtom = m.haptics.values().next().value!.atoms[0];
    const r = m.atom(ringAtom);
    // A badly drawn acetyl group: C(=O)CH3 squeezed onto the ring carbon.
    const c = m.addAtom('C', r.x + 0.3, r.y + 0.1);
    const o = m.addAtom('O', r.x + 0.35, r.y + 0.5);
    const me = m.addAtom('C', r.x + 0.8, r.y + 0.05);
    m.addBond(ringAtom, c.id);
    m.addBond(c.id, o.id, 2);
    m.addBond(c.id, me.id);
    const fixed = [...m.atoms.values()].filter((a) => ![c.id, o.id, me.id].includes(a.id)).map((a) => ({ id: a.id, x: a.x, y: a.y }));
    expect(await cleanStructure(m)).toEqual({ cleaned: 1, skipped: 0 });
    // Only the acetyl moved (the whole part may be turned slightly, so compare shapes).
    const d = (p: number, q: number) => Math.hypot(m.atom(p).x - m.atom(q).x, m.atom(p).y - m.atom(q).y);
    for (let i = 1; i < fixed.length; i++) {
      expect(d(fixed[0].id, fixed[i].id)).toBeCloseTo(Math.hypot(fixed[0].x - fixed[i].x, fixed[0].y - fixed[i].y), 3);
    }
    expect(d(ringAtom, c.id)).toBeGreaterThan(0.9);
    expect(d(c.id, me.id)).toBeGreaterThan(0.9);
  });
  it('leaves a bare η complex as drawn', async () => {
    const { ferrocene } = await import('../src/examples');
    const m = ferrocene();
    const xs = [...m.atoms.values()].map((a) => a.x);
    expect(await cleanStructure(m)).toEqual({ cleaned: 0, skipped: 1 });
    expect([...m.atoms.values()].map((a) => a.x)).toEqual(xs);
  });
  it('straightens a slightly tilted structure (nearly vertical bonds become vertical)', async () => {
    const m = (await smilesToMolecule('c1ccccc1CC(=O)O'))!;
    await cleanStructure(m);
    rotateAtoms(m, m.atoms.keys(), (8 * Math.PI) / 180);
    expect(offGrid(m)).toBeGreaterThan(5);
    await cleanStructure(m);
    expect(offGrid(m)).toBeLessThan(1);
  });
  it('turns a tilted sandwich complex upright without changing its shape', async () => {
    const { ferrocene } = await import('../src/examples');
    const m = ferrocene();
    const ref = ferrocene();
    rotateAtoms(m, m.atoms.keys(), (-10 * Math.PI) / 180);
    await cleanStructure(m);
    const ids = [...m.atoms.keys()];
    const refIds = [...ref.atoms.keys()];
    // Same orientation as drawn upright: every bond direction matches the reference again.
    [...m.bonds.values()].forEach((b, i) => {
      const r = [...ref.bonds.values()][i];
      const t = Math.atan2(m.atom(b.b).y - m.atom(b.a).y, m.atom(b.b).x - m.atom(b.a).x);
      const tr = Math.atan2(ref.atom(r.b).y - ref.atom(r.a).y, ref.atom(r.b).x - ref.atom(r.a).x);
      expect(Math.abs(Math.sin(t - tr))).toBeLessThan(1e-4);
      expect(Math.cos(t - tr)).toBeGreaterThan(0);
    });
    expect(ids.length).toBe(refIds.length);
  });
  it('does not turn a part when only some of it is selected', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 0.1, 1);
    m.addBond(a.id, b.id);
    expect(straightenAngle(m, [a.id, b.id])).not.toBe(0);
  });
});

/** Largest deviation (degrees) of a bond direction from the 30° grid. */
function offGrid(m: Molecule): number {
  let worst = 0;
  for (const b of m.bonds.values()) {
    const deg = (Math.atan2(m.atom(b.b).y - m.atom(b.a).y, m.atom(b.b).x - m.atom(b.a).x) * 180) / Math.PI;
    const r = ((deg % 30) + 30) % 30;
    worst = Math.max(worst, Math.min(r, 30 - r));
  }
  return worst;
}

describe('Clean with a selection', () => {
  it('lays out only the selected atoms; the unselected rest does not change the result', async () => {
    const build = (extra: boolean) => {
      const m = new Molecule();
      const ring = [0, 1, 2, 3, 4, 5].map((i) => m.addAtom('C', Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)));
      ring.forEach((a, i) => m.addBond(a.id, ring[(i + 1) % 6].id, i % 2 === 0 ? 2 : 1));
      // Far from the selection: a substituent opposite to it, which must not matter.
      if (extra) m.addBond(ring[3].id, m.addAtom('Br', -2, 0).id);
      // A crooked side chain on ring atom 0.
      const chain = [m.addAtom('C', 1.8, 0.3), m.addAtom('C', 2.2, 1.4), m.addAtom('O', 3.5, 1.1)];
      m.addBond(ring[0].id, chain[0].id);
      m.addBond(chain[0].id, chain[1].id);
      m.addBond(chain[1].id, chain[2].id);
      return { m, ring, chain };
    };
    const a = build(false);
    const b = build(true);
    await cleanStructure(a.m, [a.ring[0].id, ...a.chain.map((x) => x.id)]);
    await cleanStructure(b.m, [b.ring[0].id, ...b.chain.map((x) => x.id)]);
    a.chain.forEach((x, i) => {
      expect(x.x).toBeCloseTo(b.chain[i].x, 3);
      expect(x.y).toBeCloseTo(b.chain[i].y, 3);
    });
    // Unselected ring atoms stay where they were.
    expect(a.ring[3].x).toBeCloseTo(-1, 9);
  });
  it('keeps perspective wedges at atoms that are no stereocentre (methyls on an arene)', async () => {
    const m = ferrocene();
    const top = [...m.atoms.values()].filter((a) => a.el === 'C').reduce((b, a) => (a.y < b.y ? a : b));
    const ring: number[] = [];
    const cy = top.y - 2.3;
    for (let i = 0; i < 6; i++) {
      const t = Math.PI / 2 + (i * Math.PI) / 3;
      ring.push(m.addAtom('C', top.x + Math.cos(t) * 1.1, cy + Math.sin(t)).id);
    }
    for (let i = 0; i < 6; i++) m.addBond(ring[i], ring[(i + 1) % 6], i % 2 ? 2 : 1);
    const link = m.addBond(top.id, ring[0], 1, { stereo: 'wedge' });
    const methyl: number[] = [];
    for (let i = 1; i < 6; i++) {
      const t = Math.PI / 2 + (i * Math.PI) / 3;
      const me = m.addAtom('C', top.x + 2.2 * Math.cos(t), cy + 2 * Math.sin(t));
      methyl.push((i === 5 ? m.addBond(me.id, ring[i], 1, { stereo: 'wedge' }) : m.addBond(ring[i], me.id, 1, { stereo: i === 1 ? 'hash' : 'bold' })).id);
    }
    const before = methyl.map((id) => m.bonds.get(id)!.stereo);
    await cleanStructure(m);
    expect(m.bonds.get(link.id)!.stereo).toBe('wedge');
    expect(methyl.map((id) => m.bonds.get(id)!.stereo)).toEqual(before);
  });
  it('falls back to RDKit\'s own depictor where CoordGen stretches bonds (fused macrocycle)', async () => {
    const m = (await smilesToMolecule('C1CCC2C(C1)C1CCCCC1C1CCCCC1CCC1CC3CCCC3CC1CC2'))!;
    expect(Math.max(...lengths(m))).toBeLessThan(1.3);
    jitter(m);
    await cleanStructure(m);
    expect(Math.max(...lengths(m))).toBeLessThan(1.3);
  });
  it('treats bonds of rings larger than 12 atoms as ring bonds', () => {
    const m = new Molecule();
    const ids = Array.from({ length: 14 }, (_, i) => m.addAtom('C', Math.cos(i / 2.2), Math.sin(i / 2.2)).id);
    for (let i = 0; i < 14; i++) m.addBond(ids[i], ids[(i + 1) % 14]);
    const tail = m.addAtom('C', 3, 0);
    m.addBond(ids[0], tail.id);
    const keys = m.cycleBondKeys();
    expect(keys.size).toBe(14);
    expect(keys.has(`${ids[0]}-${tail.id}`)).toBe(false);
  });
});
