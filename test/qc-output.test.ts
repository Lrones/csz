import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { broaden, detectQcProgram, parseQcOutput, shiftFromShielding } from '../src/io/qc-output';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/qc/${name}`, import.meta.url), 'utf8');

describe('Gaussian output', () => {
  const out = parseQcOutput(fixture('water-gaussian.log'))!;
  it('reads program, route, charge, geometry and energies', () => {
    expect(out.program).toBe('gaussian');
    expect(out.version).toBe('16 ES64L-G16RevC.01');
    expect(out.route).toBe('B3LYP/6-31G(d) Opt Freq NMR=GIAO');
    expect(out.normal).toBe(true);
    expect(out.converged).toBe(true);
    expect([out.charge, out.multiplicity]).toEqual([0, 1]);
    expect(out.geometries).toBe(2); // standard orientations only
    expect(out.atoms.map((a) => a.el)).toEqual(['O', 'H', 'H']);
    expect(out.atoms[1].y).toBeCloseTo(0.763239, 6);
    expect(out.energy).toBeCloseTo(-76.4089533654, 9);
    expect(out.zpe).toBeCloseTo(0.021198, 6);
    expect(out.enthalpy).toBeCloseTo(-76.383977, 6);
    expect(out.gibbs).toBeCloseTo(-76.405399, 6);
  });
  it('reads vibrations with IR intensities and normal modes', () => {
    expect(out.vibrations.map((v) => v.freq)).toEqual([1713.0767, 3727.3486, 3849.0315]);
    expect(out.vibrations.map((v) => v.ir)).toEqual([75.0129, 4.3256, 18.7883]);
    expect(out.vibrations[2].mode![1]).toEqual([0, -0.56, -0.43]);
    expect(out.vibrations[0].mode).toHaveLength(3);
  });
  it('reads GIAO shieldings', () => {
    expect(out.shieldings).toEqual([
      { atom: 0, el: 'O', iso: 331.6573 },
      { atom: 1, el: 'H', iso: 31.9932 },
      { atom: 2, el: 'H', iso: 31.9932 },
    ]);
  });
});

describe('ORCA output', () => {
  const out = parseQcOutput(fixture('water-orca.out'))!;
  it('reads program, route, charge, geometry and energies', () => {
    expect(detectQcProgram(fixture('water-orca.out'))).toBe('orca');
    expect(out.version).toBe('6.0.1');
    expect(out.route).toBe('B3LYP def2-SVP Opt Freq NMR');
    expect(out.normal).toBe(true);
    expect(out.converged).toBe(true);
    expect([out.charge, out.multiplicity]).toEqual([0, 1]);
    expect(out.geometries).toBe(2);
    expect(out.atoms[1]).toEqual({ el: 'H', x: 0, y: 0.765, z: -0.476 });
    expect(out.energy).toBeCloseTo(-76.32156655, 8);
    expect(out.zpe).toBeCloseTo(0.0213, 6);
    expect(out.enthalpy).toBeCloseTo(-76.29646, 6);
    expect(out.gibbs).toBeCloseTo(-76.31789, 6);
  });
  it('reads vibrations without rotations and translations', () => {
    expect(out.vibrations.map((v) => v.freq)).toEqual([1700.12, 3756.33, 3860.45]);
    expect(out.vibrations.map((v) => v.ir)).toEqual([60.64, 3.03, 14.15]);
    expect(out.vibrations[0].mode).toEqual([
      [0, 0, 0.069],
      [0, 0.429, -0.553],
      [0, -0.429, -0.553],
    ]);
  });
  it('reads the shielding summary', () => {
    expect(out.shieldings.map((s) => [s.atom, s.el, s.iso])).toEqual([
      [0, 'O', 328.123],
      [1, 'H', 31.512],
      [2, 'H', 31.512],
    ]);
  });
});

describe('spectra helpers', () => {
  it('broadens sticks to a normalised Lorentzian', () => {
    const s = broaden([{ x: 1700, y: 60 }, { x: 3700, y: 6 }], 10);
    const at = (x: number) => s.find((p) => p[0] === x)![1];
    expect(at(1700)).toBeCloseTo(1, 3);
    expect(at(1705)).toBeCloseTo(0.5, 2);
    expect(at(3700)).toBeCloseTo(0.1, 2);
  });
  it('turns shieldings into shifts', () => {
    expect(shiftFromShielding(31.0, { kind: 'reference', sigma: 31.9 })).toBeCloseTo(0.9, 6);
    expect(shiftFromShielding(60, { kind: 'scaling', slope: -1.04, intercept: 186 })).toBeCloseTo(121.15, 2);
  });
  it('ignores other files', () => {
    expect(parseQcOutput('just text')).toBeNull();
  });
});
