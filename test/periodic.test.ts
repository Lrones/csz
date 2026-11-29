import { describe, expect, it } from 'vitest';
import { CELLS, position } from '../src/editor/periodic';

describe('periodic table layout', () => {
  it('places elements in the standard 18-column table', () => {
    expect(position(1)).toEqual({ row: 1, col: 1 });
    expect(position(2)).toEqual({ row: 1, col: 18 });
    expect(position(5)).toEqual({ row: 2, col: 13 });
    expect(position(17)).toEqual({ row: 3, col: 17 });
    expect(position(26)).toEqual({ row: 4, col: 8 });
    expect(position(78)).toEqual({ row: 6, col: 10 });
    expect(position(86)).toEqual({ row: 6, col: 18 });
    expect(position(104)).toEqual({ row: 7, col: 4 });
    expect(position(118)).toEqual({ row: 7, col: 18 });
    expect(position(57)).toEqual({ row: 9, col: 3 });
    expect(position(103)).toEqual({ row: 10, col: 17 });
  });
  it('gives every element its own cell', () => {
    const keys = new Set(CELLS.map((c) => `${c.row},${c.col}`));
    expect(CELLS).toHaveLength(118);
    expect(keys.size).toBe(118);
  });
  it('categorises', () => {
    const cat = (s: string) => CELLS.find((c) => c.symbol === s)!.category;
    expect([cat('Na'), cat('Mg'), cat('Fe'), cat('Al'), cat('Si'), cat('C'), cat('Cl'), cat('Ar'), cat('Ce'), cat('U')]).toEqual([
      'alkali', 'alkaline-earth', 'transition', 'post-transition', 'metalloid', 'nonmetal', 'halogen', 'noble-gas', 'lanthanide', 'actinide',
    ]);
  });
});
