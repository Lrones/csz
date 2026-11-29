import { ELEMENT_ROWS } from '../model/element-data';

export type Category =
  | 'alkali'
  | 'alkaline-earth'
  | 'transition'
  | 'post-transition'
  | 'metalloid'
  | 'nonmetal'
  | 'halogen'
  | 'noble-gas'
  | 'lanthanide'
  | 'actinide';

export interface Cell {
  symbol: string;
  number: number;
  weight: number;
  /** 1-based grid row (rows 9 and 10 hold the lanthanides and actinides). */
  row: number;
  /** 1-based grid column (group). */
  col: number;
  category: Category;
}

const PERIOD_START = [1, 3, 11, 19, 37, 55, 87, 119];

/** Position in the usual 18-column table with the f-block below. */
export function position(z: number): { row: number; col: number } {
  if (z >= 57 && z <= 71) return { row: 9, col: z - 57 + 3 };
  if (z >= 89 && z <= 103) return { row: 10, col: z - 89 + 3 };
  let period = 0;
  while (period + 1 < PERIOD_START.length && z >= PERIOD_START[period + 1]) period++;
  const i = z - PERIOD_START[period]; // index within the period
  const row = period + 1;
  if (row === 1) return { row, col: z === 1 ? 1 : 18 };
  if (row <= 3) return { row, col: i < 2 ? i + 1 : i + 11 };
  if (row <= 5) return { row, col: i + 1 };
  // Periods 6 and 7: the f-block (14 elements after group 3) sits below.
  if (i < 2) return { row, col: i + 1 };
  return { row, col: i - 14 + 1 };
}

const METALLOIDS = new Set(['B', 'Si', 'Ge', 'As', 'Sb', 'Te']);
const NONMETALS = new Set(['H', 'C', 'N', 'O', 'P', 'S', 'Se']);
const HALOGENS = new Set(['F', 'Cl', 'Br', 'I', 'At', 'Ts']);

export function category(symbol: string, z: number): Category {
  const { row, col } = position(z);
  if (row === 9) return 'lanthanide';
  if (row === 10) return 'actinide';
  if (col === 18) return 'noble-gas';
  if (HALOGENS.has(symbol)) return 'halogen';
  if (NONMETALS.has(symbol)) return 'nonmetal';
  if (METALLOIDS.has(symbol)) return 'metalloid';
  if (col === 1) return 'alkali';
  if (col === 2) return 'alkaline-earth';
  if (col >= 3 && col <= 12) return 'transition';
  return 'post-transition';
}

export const CELLS: Cell[] = ELEMENT_ROWS.map(([symbol, number, weight]) => ({
  symbol,
  number,
  weight,
  ...position(number),
  category: category(symbol, number),
}));
