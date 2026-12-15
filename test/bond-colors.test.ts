import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { elementColor } from '../src/model/elements';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

const o = { style: STYLES[0], colors: 'jmol' as const, dativeArrows: true, bondColoring: 'half' as const, bondGradient: false };

/** Stroke colours of the bond lines (lines only, labels are text). */
const strokes = (svg: string) => [...svg.matchAll(/<line [^>]*stroke="(#[0-9a-fA-F]{6})"/g)].map((m) => m[1].toLowerCase());

function no(): { m: Molecule; bond: ReturnType<Molecule['addBond']>; n: number; ox: number } {
  const m = new Molecule();
  const n = m.addAtom('N', 0, 0).id;
  const ox = m.addAtom('O', 1, 0).id;
  const bond = m.addBond(n, ox);
  return { m, bond, n, ox };
}

describe('coloured bonds between two coloured atoms', () => {
  const N = elementColor('N', 'jmol').toLowerCase();
  const O = elementColor('O', 'jmol').toLowerCase();

  it('half: each half in its atom colour', () => {
    const { m } = no();
    expect(new Set(strokes(renderBody(m, o)))).toEqual(new Set([N, O]));
  });
  it('full on the bond: one colour for the whole bond, the chosen end', () => {
    const { m, bond, ox } = no();
    bond.colored = 'full';
    expect(new Set(strokes(renderBody(m, o))).size).toBe(1);
    bond.colorFrom = ox;
    expect(new Set(strokes(renderBody(m, o)))).toEqual(new Set([O]));
    const back = parseCsz(serializeCsz(m)).molecule;
    expect([...back.bonds.values()][0]).toMatchObject({ colored: 'full', colorFrom: ox });
    expect(new Set(strokes(renderBody(back, o)))).toEqual(new Set([O]));
  });
  it('black on the bond overrides the atoms', () => {
    const { m, bond } = no();
    bond.colored = 'no';
    expect(new Set(strokes(renderBody(m, o)))).toEqual(new Set(['#000000']));
  });
  it('colorFrom follows the atoms when pasted (merge)', () => {
    const { m, bond, ox } = no();
    bond.colored = 'full';
    bond.colorFrom = ox;
    const t = new Molecule();
    t.merge(m, 5, 0);
    const nb = [...t.bonds.values()][0];
    expect(t.atom(nb.colorFrom!).el).toBe('O');
  });
});

describe('bond colour of its own', () => {
  it('overrides the atom colours, and survives .csz', () => {
    const { m, bond } = no();
    bond.color = '#12ab34';
    expect(new Set(strokes(renderBody(m, o)))).toEqual(new Set(['#12ab34']));
    const back = parseCsz(serializeCsz(m)).molecule;
    expect([...back.bonds.values()][0].color).toBe('#12ab34');
  });
});

describe('gradient at the end of fully coloured bonds', () => {
  const N = elementColor('N', 'jmol').toLowerCase();
  const O = elementColor('O', 'jmol').toLowerCase();
  const stops = (svg: string) => [...svg.matchAll(/<stop offset="([\d.]+)" stop-color="(#[0-9a-fA-F]{6})"/g)].map((m) => [m[1], m[2].toLowerCase()]);

  it('fades into the other atom colour right at its end, only when switched on', () => {
    const { m, bond, ox } = no();
    bond.colored = 'full';
    bond.colorFrom = ox;
    const full = { ...o, bondColoring: 'full' as const };
    expect(stops(renderBody(m, full))).toEqual([]);
    const svg = renderBody(m, { ...full, endGradient: true });
    // N at atom a: the blend sits at the N end (offset 0 → 0.2), the rest is oxygen colour.
    expect(stops(svg)).toEqual([['0', N], ['0.2', O]]);
    bond.colorFrom = undefined;
    m.atom(ox).el = 'O';
    // Heteroatom choice falls to the first atom: blend at the O end.
    const s2 = stops(renderBody(m, { ...full, endGradient: true }));
    expect(s2[0][0]).toBe('0.8');
    expect(s2[1]).toEqual(['1', O]);
  });
  it('no fade when both atoms have the same colour, and half bonds keep the middle blend', () => {
    const m = new Molecule();
    const a = m.addAtom('O', 0, 0).id;
    const b = m.addAtom('O', 1, 0).id;
    m.addBond(a, b).colored = 'full';
    expect(stops(renderBody(m, { ...o, endGradient: true }))).toEqual([]);
    const h = no();
    expect(stops(renderBody(h.m, { ...o, bondGradient: true, endGradient: true })).map((x) => x[0])).toEqual(['0.4', '0.6']);
  });
});
