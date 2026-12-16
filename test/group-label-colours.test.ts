import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { groupLabel } from '../src/render/group-labels';
import { elementColor } from '../src/model/elements';
import { STYLES } from '../src/render/style';

const style = STYLES[0];

/** A group label on a C, with its one neighbour to the left (dx < 0) or right (dx > 0). */
function labelled(abbr: string, el: string, dx: number) {
  const m = new Molecule();
  const g = m.addAtom(el, 0, 0, { abbr });
  const n = m.addAtom('P', dx, 0);
  m.addBond(g.id, n.id);
  return { m, g };
}

const tspans = (svg: string) => [...svg.matchAll(/<tspan([^>]*)>([^<]*)<\/tspan>/g)].map((x) => ({ attrs: x[1], text: x[2] }));

describe('group names in labels keep their letters together (Ph next to P)', () => {
  for (const dx of [-1, 1]) {
    const side = dx > 0 ? 'right' : 'left';
    it(`Ph with the bond from the ${side}: no letter in the colour of P`, () => {
      const { m } = labelled('Ph', 'C', dx);
      const svg = renderBody(m, { style, colors: 'jmol', dativeArrows: true });
      const ph = tspans(svg).filter((t) => t.text === 'P' || t.text === 'h' || t.text === 'Ph');
      expect(ph.length).toBeGreaterThan(0);
      for (const t of ph) expect(t.attrs, t.text).not.toContain(elementColor('P', 'jmol'));
    });
  }

  it('Bn and tBu from the right: the B is not boron', () => {
    for (const abbr of ['Bn', 'tBu']) {
      const { m } = labelled(abbr, 'C', 1);
      const svg = renderBody(m, { style, colors: 'jmol', dativeArrows: true });
      expect(svg, abbr).not.toContain(elementColor('B', 'jmol'));
    }
  });

  it('reversed Ph is P (head) + h (anchor); other atoms in a label stay their own (MeO2C)', () => {
    const { m, g } = labelled('Ph', 'C', 1);
    const runs = groupLabel(m, g, style)!.runs;
    expect(runs.map((r) => [r.text, !!r.anchor, !!r.head])).toEqual([
      ['P', false, true],
      ['h', true, false],
    ]);
    const e = labelled('CO2Et', 'C', 1);
    const svg = renderBody(e.m, { style, colors: 'jmol', dativeArrows: true });
    expect(svg).toMatch(new RegExp(`fill="${elementColor('O', 'jmol')}">O<`));
  });
});
