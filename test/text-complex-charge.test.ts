import { describe, expect, it } from 'vitest';
import { expandSymbols, textSegs } from '../src/model/label-parser';
import { Molecule } from '../src/model/molecule';
import { bracketChargeAtoms, bracketIonCharge, bracketSup, ionChargeText, labelExtents, renderBody, textBoxSvg } from '../src/render/render';
import { STYLES } from '../src/render/style';

const style = STYLES[0];
const render = (m: Molecule) => renderBody(m, { style, colors: 'mono', dativeArrows: true });

describe('text box formatting', () => {
  it('turns \\name into Greek letters and signs', () => {
    expect(expandSymbols('\\alpha-D-glucose, \\Delta, 25 \\degC')).toBe('α-D-glucose, Δ, 25 °C');
    expect(expandSymbols('\\unknown stays')).toBe('\\unknown stays');
    expect(expandSymbols('80 \\deg C, \\deg F')).toBe('80 °C, °F');
  });
  it('reads *italic* next to sub- and superscripts; a lone star stays', () => {
    expect(textSegs('*n*-Bu_4N^+')).toEqual([
      { text: 'n', kind: 'italic' },
      { text: '-Bu', kind: 'normal' },
      { text: '4', kind: 'sub' },
      { text: 'N', kind: 'normal' },
      { text: '+', kind: 'sup' },
    ]);
    expect(textSegs('π* orbital')).toEqual([{ text: 'π* orbital', kind: 'normal' }]);
    expect(textSegs('\\eta^5-Cp')).toEqual([
      { text: 'η', kind: 'normal' },
      { text: '5', kind: 'sup' },
      { text: '-Cp', kind: 'normal' },
    ]);
  });
  it('draws italic runs in a text box', () => {
    const svg = textBoxSvg({ id: 1, x: 0, y: 0, text: '*cis*-isomer, \\Delta' }, style);
    expect(svg).toMatch(/font-style="italic"[^>]*>cis</);
    expect(svg).toContain('Δ');
  });
});

/** [Co(NH3)6]3+ drawn as a cobalt with six ammine ligands, charge 3+ on Co. */
function cobaltAmmine(): Molecule {
  const m = new Molecule();
  const co = m.addAtom('Co', 0, 0, { charge: 3 });
  for (let i = 0; i < 6; i++) {
    const n = m.addAtom('N', Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3));
    m.addBond(n.id, co.id, 1, { kind: 'dative' });
  }
  return m;
}

describe('charge of complex ions outside the brackets', () => {
  it('writes the net ionic charge at a square bracket and not on the metal', () => {
    const m = cobaltAmmine();
    expect(render(m)).toMatch(/>3\+</);
    const ext = labelExtents(m, style);
    const xs = [...ext.values()];
    const br = m.addBracket('square', Math.min(...xs.map((e) => e.x1)) - 0.2, Math.min(...xs.map((e) => e.y1)) - 0.2, Math.max(...xs.map((e) => e.x2)) + 0.2, Math.max(...xs.map((e) => e.y2)) + 0.2);
    expect(bracketIonCharge(m, br)).toBe(3);
    expect(bracketSup(br, m)).toBe('3+');
    expect(bracketChargeAtoms(m, br)).toHaveLength(1);
    const svg = render(m);
    // Exactly one "3+": at the bracket.
    expect(svg.match(/3\+/g)).toHaveLength(1);
  });
  it('keeps a typed superscript such as ‡, and then the charge stays on the atom', () => {
    const m = cobaltAmmine();
    const br = m.addBracket('square', -2, -2, 2, 2, { sup: '‡' });
    expect(bracketChargeAtoms(m, br)).toEqual([]);
    expect(bracketSup(br, m)).toBe('‡');
    br.sup = '3+';
    expect(bracketChargeAtoms(m, br)).toHaveLength(1);
  });
  it('formal charges stay on their atoms', () => {
    const m = new Molecule();
    const n = m.addAtom('N', 0, 0, { charge: 1 });
    const o = m.addAtom('O', 1, 0, { charge: -1 });
    m.addBond(n.id, o.id);
    const br = m.addBracket('square', -1, -1, 2, 1);
    expect(bracketIonCharge(m, br)).toBe(0);
    expect(ionChargeText(-2)).toBe('2−');
  });
});
