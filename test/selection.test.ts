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
