import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { parseCsz, serializeCsz } from '../src/io/csz';

const render = (m: Molecule) => renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true });

/** The first highlight shape: a circle (one symbol) or a wider rounded box. */
const shape = (svg: string) => /<(circle|rect)[^>]*fill="#ffeb3b"/.exec(svg)?.[1];

describe('highlight on the head atom or the whole label', () => {
  it('covers the whole label by default and only the head atom when asked', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const n = m.addAtom('N', 1, 0, { highlight: '#ffeb3b' });
    m.addBond(c.id, n.id, 1);
    expect(shape(render(m))).toBe('rect'); // NH2
    n.highlightPart = 'head';
    expect(shape(render(m))).toBe('circle'); // N only
    expect(parseCsz(serializeCsz(m)).molecule.atom(n.id).highlightPart).toBe('head');
  });

  it('works for group labels', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const g = m.addAtom('C', 1, 0, { abbr: 'CO2Me', highlight: '#ffeb3b', highlightPart: 'head' });
    m.addBond(c.id, g.id, 1);
    expect(shape(render(m))).toBe('circle');
  });
});

describe('bond highlights', () => {
  it('draw a broad band under the bond and are saved', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    const bd = m.addBond(a.id, b.id, 1, { highlight: '#fff59d' });
    const svg = render(m);
    const band = svg.indexOf('stroke="#fff59d"');
    expect(band).toBeGreaterThan(-1);
    expect(band).toBeLessThan(svg.indexOf('stroke="#000000"'));
    expect(parseCsz(serializeCsz(m)).molecule.bonds.get(bd.id)!.highlight).toBe('#fff59d');
  });
});
