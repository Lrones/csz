import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { formula, formulaMarkup } from '../src/model/chemistry';
import { markupSegs } from '../src/model/label-parser';
import { Molecule } from '../src/model/molecule';
import { bounds, renderBody, textBoxExtent } from '../src/render/render';
import { STYLES } from '../src/render/style';

const style = STYLES[0];

describe('text boxes', () => {
  it('survive a .csz round trip', () => {
    const m = new Molecule();
    m.addAtom('C', 0, 0);
    const t = m.addText(1.25, -2.5, 'rt, 2 h\nH_2O / THF');
    const back = parseCsz(serializeCsz(m)).molecule;
    expect([...back.texts.values()]).toEqual([{ id: t.id, x: 1.25, y: -2.5, text: 'rt, 2 h\nH_2O / THF' }]);
    // New ids never collide with the loaded text box.
    expect(back.addAtom('O', 0, 0).id).toBeGreaterThan(t.id);
  });

  it('are drawn line by line with sub- and superscripts, and count for the bounds', () => {
    const m = new Molecule();
    m.addText(0, 0, 'line one\nSO_4^{2−}');
    const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true });
    expect(svg.match(/<text /g)).toHaveLength(2);
    expect(svg).toContain('>line one<');
    expect(svg).toContain('>4<');
    const e = textBoxExtent(m.texts.values().next().value!, style);
    const b = bounds(m, style);
    expect(b.w).toBeCloseTo(e.x2 - e.x1);
    expect(b.h).toBeCloseTo(e.y2 - e.y1);
  });

  it('are copied by clone and merge', () => {
    const m = new Molecule();
    m.addText(0, 0, 'note');
    expect(m.clone().texts.size).toBe(1);
    const n = new Molecule();
    n.merge(m, 2, 3);
    expect([...n.texts.values()][0]).toMatchObject({ x: 2, y: 3, text: 'note' });
  });
});

describe('formulaMarkup', () => {
  it('writes counts as subscripts, isotopes and charge as superscripts', () => {
    expect(formulaMarkup([['C', 9], ['H', 8], ['O', 4]], 0)).toBe('C_{9}H_{8}O_{4}');
    expect(formulaMarkup([['^13C', 1], ['H', 4]], 0)).toBe('^{13}CH_{4}');
    expect(formulaMarkup([['S', 1], ['O', 4]], -2)).toBe('SO_{4}^{2−}');
    expect(formulaMarkup([['N', 1], ['H', 4]], 1)).toBe('NH_{4}^{+}');
    const segs = markupSegs('C_{10}H_{10}Fe');
    expect(segs.map((s) => [s.text, s.kind])).toEqual([['C', 'normal'], ['10', 'sub'], ['H', 'normal'], ['10', 'sub'], ['Fe', 'normal']]);
  });

  it('matches the formula of a drawn structure', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('O', 1, 0);
    m.addBond(a.id, b.id);
    const f = formula(m);
    expect(formulaMarkup(f.parts, f.charge)).toBe('CH_{4}O');
    expect(f.mw.toFixed(2)).toBe('32.04');
  });
});
