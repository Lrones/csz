import { describe, expect, it } from 'vitest';
import {
  analysisSentence,
  defaultTolerance,
  elementalAnalysis,
  formatValue,
  fromUnit,
  withinTolerance,
} from '../src/chem/elemental-analysis';
import { element } from '../src/model/elements';
import { smilesToMolecule } from '../src/chem/rdkit';
import { formula } from '../src/model/chemistry';

const aspirin: [string, number][] = [['C', 9], ['H', 8], ['O', 4]];

describe('standard atomic weights', () => {
  it('uses the IUPAC CIAAW values (conventional values for interval elements, 2024 revisions)', () => {
    expect(element('H')!.weight).toBe(1.008);
    expect(element('Li')!.weight).toBe(6.94);
    expect(element('S')!.weight).toBe(32.06);
    expect(element('Cl')!.weight).toBe(35.45);
    expect(element('Zn')!.weight).toBe(65.38);
    expect(element('Pt')!.weight).toBe(195.084);
    expect(element('Zr')!.weight).toBe(91.222);
    expect(element('Gd')!.weight).toBe(157.249);
  });
});

describe('elemental analysis', () => {
  it('computes the mass fractions of aspirin', () => {
    const { rows, mw } = elementalAnalysis(aspirin);
    expect(mw).toBeCloseTo(180.159, 3);
    expect(rows.map((r) => r.symbol)).toEqual(['C', 'H', 'O']);
    expect(formatValue(rows[0].fraction, '%')).toBe('60.00');
    expect(formatValue(rows[1].fraction, '%')).toBe('4.48');
    expect(formatValue(rows[2].fraction, '%')).toBe('35.52');
    expect(rows.reduce((s, r) => s + r.fraction, 0)).toBeCloseTo(1, 12);
  });

  it('counts labelled isotopes with their own mass, under their element', () => {
    // CDCl3: deuterium burns to water like hydrogen.
    const { rows, mw } = elementalAnalysis([['C', 1], ['^2H', 1], ['Cl', 3]]);
    expect(mw).toBeCloseTo(12.011 + 2.014102 + 3 * 35.45, 4);
    expect(rows.find((r) => r.symbol === 'H')!.fraction).toBeCloseTo(2.014102 / mw, 6);
  });

  it('takes every element of a metal complex and reports metals in ppm on request', async () => {
    const m = (await smilesToMolecule('Cl[Pd](Cl)(<-N)<-N'))!; // Pd(NH3)2Cl2
    const f = formula(m);
    const { rows } = elementalAnalysis(f.parts);
    expect(rows.map((r) => r.symbol).sort()).toEqual(['Cl', 'H', 'N', 'Pd']);
    const pd = rows.find((r) => r.symbol === 'Pd')!;
    expect(pd.fraction).toBeCloseTo(106.42 / (106.42 + 2 * 35.45 + 2 * 14.007 + 6 * 1.008), 8);
    expect(formatValue(pd.fraction, 'ppm')).toBe(Math.round(pd.fraction * 1e6).toString());
    expect(formatValue(0.0001234, 'ppm')).toBe('123');
    expect(formatValue(0.00000123, 'ppm')).toBe('1.23');
  });

  it('checks tolerances: ±0.4 percentage points for C, H, N, S, relative for the rest', () => {
    expect(defaultTolerance('C')).toEqual({ mode: 'abs', value: 0.004 });
    expect(defaultTolerance('Pd').mode).toBe('rel');
    expect(withinTolerance(0.6, fromUnit(60.4, '%'), { mode: 'abs', value: 0.004 })).toBe(true);
    expect(withinTolerance(0.6, fromUnit(60.41, '%'), { mode: 'abs', value: 0.004 })).toBe(false);
    expect(withinTolerance(0.6, null, { mode: 'abs', value: 0.004 })).toBeNull();
    // ICP-OES: 500 ppm ± 2 % relative.
    expect(withinTolerance(fromUnit(500, 'ppm'), fromUnit(509, 'ppm'), { mode: 'rel', value: 2 })).toBe(true);
    expect(withinTolerance(fromUnit(500, 'ppm'), fromUnit(511, 'ppm'), { mode: 'rel', value: 2 })).toBe(false);
    // A tight absolute tolerance in ppm.
    expect(withinTolerance(fromUnit(500, 'ppm'), fromUnit(503, 'ppm'), { mode: 'abs', value: fromUnit(5, 'ppm') })).toBe(true);
  });

  it('writes the journal sentence', () => {
    const { rows } = elementalAnalysis(aspirin);
    const found = new Map([
      ['C', 0.5987],
      ['H', 0.0451],
    ]);
    const text = analysisSentence(aspirin, rows, new Set(['C', 'H']), found, new Map());
    expect(text).toBe('Anal. Calcd for C9H8O4: C, 60.00; H, 4.48. Found: C, 59.87; H, 4.51.');
    expect(analysisSentence(aspirin, rows, new Set(['C', 'H']), new Map(), new Map())).toBe('Anal. Calcd for C9H8O4: C, 60.00; H, 4.48.');
    const ppm = analysisSentence([['C', 1], ['^2H', 1], ['Cl', 3]], elementalAnalysis([['C', 1], ['^2H', 1], ['Cl', 3]]).rows, new Set(['C']), new Map(), new Map([['C', 'ppm' as const]]));
    expect(ppm).toMatch(/^Anal\. Calcd for C\(2H\)Cl3: C, \d+ ppm\.$/);
  });
});
