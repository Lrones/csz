import { describe, expect, it } from 'vitest';
import { pointInPolygon } from '../src/editor/editor';
import { addRing } from '../src/editor/sketch';
import { formula } from '../src/model/chemistry';
import { Molecule } from '../src/model/molecule';

describe('selection helpers', () => {
  it('tests points against a lasso polygon', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
    ];
    expect(pointInPolygon({ x: 1, y: 1 }, square)).toBe(true);
    expect(pointInPolygon({ x: 3, y: 1 }, square)).toBe(false);
  });
  it('takes a part of the drawing with its bonds', () => {
    const m = new Molecule();
    const ring = addRing(m, 6, { center: { x: 0, y: 0 } });
    const me = m.addAtom('C', 2, 0);
    m.addBond(ring[0].id, me.id);
    const part = m.subset(ring.map((a) => a.id));
    expect(part.atoms.size).toBe(6);
    expect(part.bonds.size).toBe(6);
    expect(formula(part).formula).toBe('C6H12');
  });
});

describe('copy and paste', () => {
  it('merges a copied part with all properties under new ids, shifted', async () => {
    const { parseCsz, serializeCsz } = await import('../src/io/csz');
    const m = new Molecule();
    const fe = m.addAtom('Fe', 0, 0, { charge: 2 });
    const ring = addRing(m, 5, { center: { x: 0, y: -2 } });
    m.addHaptic(fe.id, ring.map((a) => a.id));
    const o = m.addAtom('O', 3, 0, { radical: 1, lonePairs: true, abbr: undefined });
    const c = m.addAtom('C', 4, 0);
    m.addBond(o.id, c.id, 1, { stereo: 'bold', colored: 'full' });
    // Copy via CSZ like the editor does, then paste.
    const clip = parseCsz(serializeCsz(m.subset(m.atoms.keys()))).molecule;
    const before = m.atoms.size;
    const ids = m.merge(clip, 1.5, 1.5);
    expect(ids).toHaveLength(before);
    expect(m.atoms.size).toBe(2 * before);
    expect(m.haptics.size).toBe(2);
    expect(ids.every((id) => !clip.atoms.has(id) || id >= before)).toBe(true);
    const o2 = ids.map((id) => m.atom(id)).find((a) => a.el === 'O')!;
    expect(o2).toMatchObject({ x: 4.5, y: 1.5, radical: 1, lonePairs: true });
    const fe2 = ids.map((id) => m.atom(id)).find((a) => a.el === 'Fe')!;
    expect(fe2.charge).toBe(2);
    const bond2 = [...m.bonds.values()].find((b) => b.a === o2.id || b.b === o2.id)!;
    expect(bond2).toMatchObject({ stereo: 'bold', colored: 'full' });
  });
});

describe('double click selects the chemical unit', () => {
  it('picks the ring of a ring bond and the chain of a side chain', async () => {
    const { chemicalUnit } = await import('../src/editor/editor');
    const m = new Molecule();
    const ring = addRing(m, 6, { center: { x: 0, y: 0 } });
    const c1 = m.addAtom('C', 2, 0);
    const c2 = m.addAtom('C', 3, 0.5);
    const o = m.addAtom('O', 4, 0);
    m.addBond(ring[0].id, c1.id);
    m.addBond(c1.id, c2.id);
    m.addBond(c2.id, o.id);
    const rb = m.bondBetween(ring[1].id, ring[2].id)!;
    expect(chemicalUnit(m, { type: 'bond', id: rb.id }).sort()).toEqual(ring.map((a) => a.id).sort());
    expect(chemicalUnit(m, { type: 'atom', id: c2.id }).sort()).toEqual([c1.id, c2.id, o.id].sort());
    // The bond joining chain and ring: the chain with the ring atom it hangs on.
    const link = m.bondBetween(ring[0].id, c1.id)!;
    expect(chemicalUnit(m, { type: 'bond', id: link.id }).sort()).toEqual([ring[0].id, c1.id, c2.id, o.id].sort());
  });
});
