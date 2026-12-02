import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

const o = { style: STYLES[0], colors: 'mono' as const, dativeArrows: true };

describe('label highlight', () => {
  it('draws a highlighter box behind the label and survives .csz, clone and subset', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const n = m.addAtom('N', 1, 0, { highlight: '#fff176' });
    m.addBond(c.id, n.id);
    const svg = renderBody(m, o);
    expect(svg).toContain('<filter id="csz-hl-fff176"');
    expect(svg).toMatch(/<g filter="url\(#csz-hl-fff176\)"><text[^>]*>N/);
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
