import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { bondSplitPoints, type RenderOptions } from '../src/render/render';
import { STYLES } from '../src/render/style';

const opts = (o: Partial<RenderOptions>): RenderOptions => ({ style: STYLES[0], colors: 'jmol', dativeArrows: true, editor: true, ...o });

/** C–O with the O label: the visible line is shortened at O, so its colour change is nearer C. */
function co(order: 1 | 2 = 1) {
  const m = new Molecule();
  const c = m.addAtom('C', 0, 0);
  const o = m.addAtom('O', 1, 0);
  const b = m.addBond(c.id, o.id);
  b.order = order;
  return { m, b };
}

describe('colour change of half-coloured bonds', () => {
  for (const gradient of [true, false])
    it(`lies in the middle of the visible line (gradient ${gradient})`, () => {
      for (const order of [1, 2] as const) {
        const { m, b } = co(order);
        const sp = bondSplitPoints(m, opts({ bondColoring: 'half', bondGradient: gradient }), [b.id]).get(b.id)!;
        expect(sp).toBeTruthy();
        expect(sp.x).toBeGreaterThan(0.3);
        expect(sp.x).toBeLessThan(0.5);
      }
    });
  it('is absent for black and fully coloured bonds', () => {
    const { m, b } = co();
    expect(bondSplitPoints(m, opts({ bondColoring: 'no' }), [b.id]).size).toBe(0);
    expect(bondSplitPoints(m, opts({ bondColoring: 'full', endGradient: true }), [b.id]).size).toBe(0);
  });
});
