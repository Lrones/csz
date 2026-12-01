import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { Molecule } from '../src/model/molecule';
import { hasLabel, renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

describe('explicit carbon labels', () => {
  const ethanol = () => {
    const m = new Molecule();
    const c1 = m.addAtom('C', 0, 0);
    const c2 = m.addAtom('C', 0.87, -0.5);
    const o = m.addAtom('O', 1.73, 0);
    m.addBond(c1.id, c2.id);
    m.addBond(c2.id, o.id);
    return { m, c1, c2 };
  };
  it('draws a carbon with showLabel as CH3 / CH2 with automatic hydrogens', () => {
    const { m, c1, c2 } = ethanol();
    expect(hasLabel(m, c1)).toBe(false);
    c1.showLabel = true;
    c2.showLabel = true;
    expect(hasLabel(m, c1)).toBe(true);
    const svg = renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true });
    const texts = svg.match(/<text[^>]*>.*?<\/text>/g)!.map((t) => t.replace(/<[^>]+>/g, ''));
    expect(texts.filter((t) => t === 'C')).toHaveLength(2);
    expect(texts).toContain('H3');
    expect(texts).toContain('H2');
    // Terminal CH3 bonded to the right: the hydrogens go on the left (H3C).
    const hx = Number(svg.match(/<text x="([-\d.]+)"[^>]*>(?:<tspan[^>]*>)?H(?:<\/tspan>)?<tspan[^>]*>3/)?.[1] ?? NaN);
    expect(hx).toBeLessThan(0);
  });
  it('round-trips through .csz', () => {
    const { m, c1 } = ethanol();
    c1.showLabel = true;
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.atom(c1.id).showLabel).toBe(true);
    expect([...back.atoms.values()].filter((a) => a.showLabel)).toHaveLength(1);
  });
});

describe('label colours', () => {
  it('colours only the element symbol, the attached H stays black (H2S)', () => {
    const m = new Molecule();
    m.addAtom('S', 0, 0);
    const svg = renderBody(m, { style: STYLES[0], colors: 'jmol', dativeArrows: true });
    const s = svg.match(/<text[^>]*fill="([^"]+)"[^>]*>S<\/text>/)!;
    const h = svg.match(/<text[^>]*fill="([^"]+)"[^>]*><tspan>H<\/tspan>/)!;
    expect(s[1]).not.toBe('#000');
    expect(h[1]).toBe('#000');
  });

  it('colours the H too when the atom asks for it (colorH), and keeps that in .csz', () => {
    const m = new Molecule();
    const a = m.addAtom('S', 0, 0);
    a.colorH = true;
    const svg = renderBody(m, { style: STYLES[0], colors: 'jmol', dativeArrows: true });
    const s = svg.match(/<text[^>]*fill="([^"]+)"[^>]*>S<\/text>/)!;
    const h = svg.match(/<text[^>]*fill="([^"]+)"[^>]*><tspan>H<\/tspan>/)!;
    expect(h[1]).toBe(s[1]);
    const back = parseCsz(serializeCsz(m)).molecule;
    expect([...back.atoms.values()][0].colorH).toBe(true);
  });
});

describe('bond colour gradient', () => {
  it('blends a half-coloured bond with a short gradient instead of two halves', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const n = m.addAtom('N', 1, 0);
    m.addBond(c.id, n.id, 1, { colored: 'half' });
    const o = { style: STYLES[0], colors: 'jmol' as const, dativeArrows: true };
    const hard = renderBody(m, o);
    expect(hard).not.toContain('linearGradient');
    expect((hard.match(/<line /g) ?? []).length).toBe(2);
    const soft = renderBody(m, { ...o, bondGradient: true });
    expect(soft).toContain('<linearGradient id="csz-g1" gradientUnits="userSpaceOnUse"');
    expect((soft.match(/<line /g) ?? []).length).toBe(1);
    expect(soft).toContain('stroke="url(#csz-g1)"');
  });
});

describe('wedges and hashes', () => {
  const mk = (stereo: 'wedge' | 'hash', end = 'O') => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const o = m.addAtom(end, 1, 0);
    m.addBond(c.id, o.id, 1, { stereo });
    return m;
  };
  const o = { style: STYLES[0], colors: 'jmol' as const, dativeArrows: true, bondColoring: 'half' as const };
  it('a half-coloured wedge uses the gradient, or two halves without it', () => {
    expect(renderBody(mk('wedge'), { ...o, bondGradient: true })).toMatch(/<path[^>]*fill="url\(#csz-g\d+\)"/);
    expect(renderBody(mk('wedge'), { ...o, bondGradient: false }).match(/<path /g)).toHaveLength(2);
  });
  it('a hashed wedge has a hash at both ends of the wedge outline', () => {
    const svg = renderBody(mk('hash', 'C'), { ...o, colors: 'mono' });
    const lines = [...svg.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)"/g)].map((m) => (Number(m[1]) + Number(m[3])) / 2);
    const k = STYLES[0].bondLength;
    expect(Math.min(...lines)).toBeCloseTo(0, 1);
    expect(Math.max(...lines)).toBeCloseTo(k, 1);
  });
});
