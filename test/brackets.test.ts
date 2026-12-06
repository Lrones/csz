import { describe, expect, it } from 'vitest';
import { eraseAt } from '../src/editor/erase';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { Molecule } from '../src/model/molecule';
import { renderBody, renderSvgDocument } from '../src/render/render';
import { STYLES } from '../src/render/style';

const o = { style: STYLES[0], colors: 'mono' as const, dativeArrows: true };

function ion(): Molecule {
  const m = new Molecule();
  const n = m.addAtom('N', 0, 0, { charge: 1 });
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) m.addBond(n.id, m.addAtom('C', x, y).id);
  m.addBracket('square', -1.4, -1.4, 1.4, 1.4, { sup: '+' });
  return m;
}

describe('brackets', () => {
  it('draws square and round brackets with superscript and subscript text', () => {
    const m = ion();
    const svg = renderBody(m, o);
    expect(svg).toMatch(/<path d="M[^"]* L[^"]*" fill="none"/);
    expect(svg).toContain('>+</tspan>');
    const br = [...m.brackets.values()][0];
    br.kind = 'round';
    br.sub = 'n';
    expect(renderBody(m, o)).toMatch(/<path d="M[^"]* C[^"]*"/);
    expect(renderBody(m, o)).toContain('>n</tspan>');
    // The exported document makes room for the bracket text.
    const vb = renderSvgDocument(m, o).match(/viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/)!;
    expect(Number(vb[1]) + Number(vb[3])).toBeGreaterThan(1.4 * STYLES[0].bondLength);
  });
  it('round-trips through .csz, clone, copy (subset) and paste (merge)', () => {
    const m = ion();
    const back = parseCsz(serializeCsz(m)).molecule;
    expect([...back.brackets.values()][0]).toMatchObject({ kind: 'square', x1: -1.4, x2: 1.4, sup: '+' });
    expect(m.clone().brackets.size).toBe(1);
    const part = m.subset(m.atoms.keys());
    expect(part.brackets.size).toBe(1);
    expect(m.subset([[...m.atoms.keys()][0]]).brackets.size).toBe(0);
    const target = new Molecule();
    target.merge(part, 5, 0);
    expect([...target.brackets.values()][0].x1).toBeCloseTo(3.6);
  });
  it('the eraser removes a bracket it touches', () => {
    const m = ion();
    expect(eraseAt(m, { x: 1.4, y: 0.3 })).toBe(true);
    expect(m.brackets.size).toBe(0);
  });
});

describe('curly brackets', () => {
  it('renders, and survives a .csz round trip', () => {
    const mol = new Molecule();
    mol.addAtom('C', 0, 0);
    mol.addBracket('curly', -1, -1, 1, 1, { sub: 'n' });
    const svg = renderBody(mol, o);
    expect(svg).toMatch(/<path d="M[^"]*Q[^"]*"/);
    const back = parseCsz(serializeCsz(mol));
    expect([...back.molecule.brackets.values()][0]).toMatchObject({ kind: 'curly', sub: 'n' });
  });
});
