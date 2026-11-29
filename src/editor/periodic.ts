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

/** English element names (IUPAC spelling: aluminium, caesium, sulfur), index = Z - 1. */
export const ELEMENT_NAMES = [
  'Hydrogen', 'Helium', 'Lithium', 'Beryllium', 'Boron', 'Carbon', 'Nitrogen', 'Oxygen', 'Fluorine', 'Neon',
  'Sodium', 'Magnesium', 'Aluminium', 'Silicon', 'Phosphorus', 'Sulfur', 'Chlorine', 'Argon', 'Potassium', 'Calcium',
  'Scandium', 'Titanium', 'Vanadium', 'Chromium', 'Manganese', 'Iron', 'Cobalt', 'Nickel', 'Copper', 'Zinc',
  'Gallium', 'Germanium', 'Arsenic', 'Selenium', 'Bromine', 'Krypton', 'Rubidium', 'Strontium', 'Yttrium', 'Zirconium',
  'Niobium', 'Molybdenum', 'Technetium', 'Ruthenium', 'Rhodium', 'Palladium', 'Silver', 'Cadmium', 'Indium', 'Tin',
  'Antimony', 'Tellurium', 'Iodine', 'Xenon', 'Caesium', 'Barium', 'Lanthanum', 'Cerium', 'Praseodymium', 'Neodymium',
  'Promethium', 'Samarium', 'Europium', 'Gadolinium', 'Terbium', 'Dysprosium', 'Holmium', 'Erbium', 'Thulium', 'Ytterbium',
  'Lutetium', 'Hafnium', 'Tantalum', 'Tungsten', 'Rhenium', 'Osmium', 'Iridium', 'Platinum', 'Gold', 'Mercury',
  'Thallium', 'Lead', 'Bismuth', 'Polonium', 'Astatine', 'Radon', 'Francium', 'Radium', 'Actinium', 'Thorium',
  'Protactinium', 'Uranium', 'Neptunium', 'Plutonium', 'Americium', 'Curium', 'Berkelium', 'Californium', 'Einsteinium', 'Fermium',
  'Mendelevium', 'Nobelium', 'Lawrencium', 'Rutherfordium', 'Dubnium', 'Seaborgium', 'Bohrium', 'Hassium', 'Meitnerium', 'Darmstadtium',
  'Roentgenium', 'Copernicium', 'Nihonium', 'Flerovium', 'Moscovium', 'Livermorium', 'Tennessine', 'Oganesson',
];

/** Period, group and block of an element. */
export function placement(z: number): { period: number; group: number | null; block: 's' | 'p' | 'd' | 'f' } {
  const { row, col } = position(z);
  const period = row >= 9 ? row - 3 : row;
  if (row >= 9) return { period, group: null, block: 'f' };
  const block = col <= 2 || z === 2 ? 's' : col >= 13 ? 'p' : 'd';
  return { period, group: col, block };
}
