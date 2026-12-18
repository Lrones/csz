import { describe, expect, it } from 'vitest';
import { ADDUCTS, adductsFor, chargeScalable, compositionOf, isotopePattern, makeIon, monoisotopicMz, simulate, withCharge, type Ion } from '../src/chem/mass-spectrum';

const adduct = (id: string) => ADDUCTS.find((a) => a.id === id)!;
const ion = (parts: [string, number][], id: string, charge = 0) => makeIon(compositionOf(parts), charge, adduct(id)) as Ion;
const aspirin: [string, number][] = [['C', 9], ['H', 8], ['O', 4]];

describe('ions and adducts', () => {
  it('computes [M+H]+ of aspirin with the electron mass', () => {
    const i = ion(aspirin, 'M+H');
    expect(i.label).toBe('[M+H]+');
    expect(i.z).toBe(1);
    expect(monoisotopicMz(i)).toBeCloseTo(181.04954, 4);
  });

  it('computes [M−H]− and doubly charged ions', () => {
    expect(monoisotopicMz(ion(aspirin, 'M-H'))).toBeCloseTo(179.03498, 4);
    const two = ion(aspirin, 'M+2H');
    expect(two.label).toBe('[M+2H]2+');
    expect(monoisotopicMz(two)).toBeCloseTo((180.04226 + 2 * 1.007276) / 2, 4);
  });

  it('writes radical ions as [M]+•', () => {
    expect(ion(aspirin, 'M.+').label).toBe('[M]+•');
  });

  it('refuses to remove atoms the structure lacks', () => {
    expect(typeof makeIon(compositionOf([['C', 1], ['Cl', 4]]), 0, adduct('M-H'))).toBe('string');
  });

  it('offers the drawn ion for charged species only', () => {
    expect(adductsFor(0).some((a) => a.id === 'M')).toBe(false);
    expect(adductsFor(1)[0].id).toBe('M');
    expect(ion([['N', 1], ['H', 4]], 'M', 1).label).toBe('[M]+');
  });
});

describe('isotope pattern', () => {
  it('gives the 13C fine structure of C9', () => {
    const s = simulate(isotopePattern(ion(aspirin, 'M+H')), Infinity, 0.001).peaks;
    const c13 = s.find((p) => p.label === '13C')!;
    // 9 · 1.07/98.93 ≈ 9.73 %
    expect(c13.rel).toBeCloseTo(9.73, 1);
    expect(c13.mz - s[0].mz).toBeCloseTo(1.003355, 5);
    expect(s.find((p) => p.label === '18O')!.mz - s[0].mz).toBeCloseTo(2.004246, 5);
  });

  it('gives the Cl2 pattern 100 : 64 : 10', () => {
    const peaks = simulate(isotopePattern(ion([['C', 1], ['H', 2], ['Cl', 2]], 'M.+')), 5000).peaks;
    const big = peaks.filter((p) => p.rel > 5);
    expect(big.map((p) => Math.round(p.mz))).toEqual([84, 86, 88]);
    expect(big[1].rel).toBeCloseTo(64, -0.5);
    expect(big[2].rel).toBeCloseTo(10.5, -0.5);
  });

  it('separates 13C2 from 34S only at high resolution', () => {
    const sticks = isotopePattern(ion([['C', 10], ['H', 10], ['S', 1]], 'M+H'));
    const count = (r: number) => simulate(sticks, r).peaks.filter((p) => p.mz > 164.5 && p.mz < 165.5 && p.rel > 0.3).length;
    // Δm(34S − 13C2) ≈ 0.0109 Da: unresolved at 10 000, resolved at 120 000.
    expect(count(10000)).toBe(1);
    expect(count(120000)).toBeGreaterThanOrEqual(2);
  });

  it('puts the monoisotopic peak of ferrocene at 56Fe and shows 54Fe below it', () => {
    const i = ion([['C', 10], ['H', 10], ['Fe', 1]], 'M.+');
    const peaks = simulate(isotopePattern(i), 60000).peaks;
    const top = peaks.reduce((a, b) => (b.rel > a.rel ? b : a));
    expect(top.mz).toBeCloseTo(monoisotopicMz(i), 3);
    expect(peaks.find((p) => p.label === '54Fe')!.rel).toBeCloseTo(6.4, 0);
  });

  it('keeps labelled atoms as a single isotope', () => {
    const i = ion([['^13C', 1], ['H', 4]], 'M.+');
    expect(monoisotopicMz(i)).toBeCloseTo(13.003355 + 4 * 1.007825 - 0.000549, 5);
  });

  it('handles larger metal complexes quickly', () => {
    const t = performance.now();
    const sticks = isotopePattern(ion([['C', 54], ['H', 45], ['Cl', 1], ['P', 3], ['Rh', 1]], 'M+Na'));
    simulate(sticks, 60000);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(sticks.length).toBeGreaterThan(10);
  });
});

describe('fragments', () => {
  it('offers the fragment itself as a cation or anion, first', () => {
    const list = adductsFor(0, true);
    expect(list.slice(0, 2).map((a) => a.id)).toEqual(['F+', 'F-']);
    expect(adductsFor(0).some((a) => a.fragmentOnly)).toBe(false);
    const acylium = makeIon(compositionOf([['C', 1], ['O', 1], ['Cl', 1]]), 0, list[0]) as Ion;
    expect(acylium.label).toBe('[M]+');
    expect(monoisotopicMz(acylium)).toBeCloseTo(12 + 15.994915 + 34.968853 - 0.000549, 5);
  });
});

describe('combined spectra (fragments)', () => {
  it('keeps the species of each peak and counts merged isotopologues per species', () => {
    const a = isotopePattern(makeIon(compositionOf([['C', 6], ['H', 6]]), 0, ADDUCTS.find((x) => x.id === 'M+H')!) as Ion).map((s) => ({ ...s, species: 0 }));
    const b = isotopePattern(makeIon(compositionOf([['C', 3], ['H', 3]]), 0, ADDUCTS.find((x) => x.id === 'F+')!) as Ion).map((s) => ({ ...s, p: s.p * 0.5, species: 1 }));
    const sticks = [...a, ...b].sort((x, y) => x.mz - y.mz);
    for (const r of [60000, Infinity]) {
      const spec = simulate(sticks, r);
      const top = (k: number) => spec.peaks.filter((p) => p.species === k).sort((x, y) => y.rel - x.rel)[0];
      expect(top(0).mz).toBeCloseTo(79.0542, 3);
      expect(top(1).mz).toBeCloseTo(39.0229, 3);
      expect(top(1).rel).toBeGreaterThan(30);
    }
  });
});

describe('charge number', () => {
  it('takes a singly charged ion type z times', () => {
    const two = withCharge(adduct('M+H'), 2);
    const i = makeIon(compositionOf(aspirin), 0, two) as Ion;
    expect(i.label).toBe('[M+2H]2+');
    expect(i.z).toBe(2);
    // Same ion as the fixed [M+2H]2+ entry.
    expect(monoisotopicMz(i)).toBeCloseTo(monoisotopicMz(ion(aspirin, 'M+2H')), 9);
    expect((makeIon(compositionOf(aspirin), 0, withCharge(adduct('M-H'), 3)) as Ion).label).toBe('[M−3H]3−');
    expect((makeIon(compositionOf(aspirin), 0, withCharge(adduct('M+NH4'), 2)) as Ion).label).toBe('[M+2NH4]2+');
    // A doubly charged fragment ion: two electrons removed, not written as a radical.
    const f = makeIon(compositionOf(aspirin), 0, withCharge(adduct('F+'), 2)) as Ion;
    expect(f.label).toBe('[M]2+');
    expect(monoisotopicMz(f) * 2).toBeCloseTo(monoisotopicMz(ion(aspirin, 'F+')) - 0.000548579909, 6);
    expect(withCharge(adduct('M.+'), 2).label).toBe('[M]');
  });
  it('leaves fixed ion types alone', () => {
    for (const id of ['M+H+Na', '2M+H', 'M+H-H2O', 'M']) {
      expect(chargeScalable(adduct(id))).toBe(false);
      expect(withCharge(adduct(id), 3)).toBe(adduct(id));
    }
  });
});
