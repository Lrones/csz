import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { defaultHighlight } from '../src/model/elements';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

const o = { style: STYLES[0], colors: 'mono' as const, dativeArrows: true };

describe('label highlight', () => {
  it('uses a rounded box for wider labels', () => {
    const m = new Molecule();
    m.addAtom('N', 0, 0, { highlight: '#b3e5fc' }); // NH3: wider than high
    expect(renderBody(m, o)).toMatch(/<rect [^>]*rx="[\d.]+"[^>]*fill="#b3e5fc"/);
  });
  it('starts with the complementary colour of the element (light), yellow for carbon', () => {
    expect(defaultHighlight('C')).toBe('#fff176');
    const n = defaultHighlight('N'); // blue element → light orange/yellow
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(n.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(b);
    expect(Math.min(r, g, b)).toBeGreaterThan(120);
  });
  it('draws a highlighter box behind the label and survives .csz, clone and subset', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const n = m.addAtom('Cl', 1, 0, { highlight: '#fff176' });
    m.addBond(c.id, n.id);
    const svg = renderBody(m, o);
    // A circle around the single symbol, drawn before (under) the bonds.
    const circle = svg.indexOf('<circle');
    expect(circle).toBeGreaterThanOrEqual(0);
    expect(svg.slice(circle, circle + 120)).toContain('fill="#fff176"');
    expect(circle).toBeLessThan(svg.indexOf('<line') >= 0 ? svg.indexOf('<line') : svg.indexOf('<path'));
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.atom(n.id).highlight).toBe('#fff176');
    expect(m.clone().atom(n.id).highlight).toBe('#fff176');
    expect(m.subset([n.id]).atom(n.id).highlight).toBe('#fff176');
  });
  it('ignores invalid colours in .csz files', () => {
    const m = new Molecule();
    m.addAtom('N', 0, 0, { highlight: 'url(javascript:x)' });
    expect(parseCsz(serializeCsz(m)).molecule.atom(1).highlight).toBeUndefined();
  });
});
