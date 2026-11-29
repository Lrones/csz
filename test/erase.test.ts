import { describe, expect, it } from 'vitest';
import { eraseAlong, eraseAt } from '../src/editor/erase';
import { addRing } from '../src/editor/sketch';
import { Molecule } from '../src/model/molecule';

describe('eraser', () => {
  it('removes everything it is dragged across, not only the first atom', () => {
    const m = new Molecule();
    const atoms = [0, 1, 2, 3, 4].map((i) => m.addAtom('C', i * 0.87, i % 2 ? -0.5 : 0));
    for (let i = 0; i < 4; i++) m.addBond(atoms[i].id, atoms[i + 1].id);
    // One fast swipe along the whole chain.
    expect(eraseAlong(m, { x: -0.1, y: -0.2 }, { x: 3.6, y: -0.2 })).toBe(true);
    expect(m.atoms.size).toBe(0);
    expect(m.bonds.size).toBe(0);
  });
  it('cuts a ring where it is crossed and keeps the rest', () => {
    const m = new Molecule();
    addRing(m, 6, { center: { x: 0, y: 0 } });
    // Vertical swipe through the right-hand bond only.
    eraseAlong(m, { x: 0.95, y: -0.1 }, { x: 0.8, y: 0.1 });
    expect(m.bonds.size).toBe(5);
    expect(m.atoms.size).toBe(6);
  });
  it('removes η bonds it touches', () => {
    const m = new Molecule();
    const ring = addRing(m, 5, { center: { x: 0, y: 0 } });
    const fe = m.addAtom('Fe', 0, 2);
    m.addHaptic(fe.id, ring.map((a) => a.id));
    expect(eraseAt(m, { x: 0, y: 1.3 })).toBe(true);
    expect(m.haptics.size).toBe(0);
    expect(m.atoms.size).toBe(6);
  });
});
