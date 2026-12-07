import { describe, expect, it } from 'vitest';
import { capHeight, convexHull, textHull } from '../src/render/fonts';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

const style = STYLES[0];

describe('label metrics from the built-in fonts', () => {
  it('reads the cap height from the font', () => {
    expect(capHeight('Arimo')).toBeGreaterThan(0.6);
    expect(capHeight('Arimo')).toBeLessThan(0.75);
    expect(capHeight('Tinos')).toBeLessThan(capHeight('Arimo') + 0.05);
  });
  it('builds a convex hull of the glyph outlines', () => {
    expect(convexHull([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0.5, y: 0.2 }, { x: 1, y: 1 }, { x: 0, y: 1 }])).toHaveLength(4);
    const o = textHull('Arimo', 'O');
    const xs = o.map((p) => p.x);
    const ys = o.map((p) => p.y);
    // An O spans about the cap height above the baseline (y down: negative).
    expect(Math.min(...ys)).toBeLessThan(-0.65);
    expect(Math.max(...ys)).toBeGreaterThan(-0.05);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.6);
  });
  it('ends bonds at the same gap from a round O in every direction', () => {
    const ends: number[] = [];
    for (const deg of [0, 30, 60, 90]) {
      const m = new Molecule();
      const o = m.addAtom('O', 0, 0);
      const r = (deg * Math.PI) / 180;
      const c = m.addAtom('C', Math.cos(r), Math.sin(r));
      m.addBond(o.id, c.id);
      const line = renderBody(m, { style, colors: 'mono', dativeArrows: true }).match(/<line x1="([-\d.]+)" y1="([-\d.]+)"/)!;
      ends.push(Math.hypot(Number(line[1]), Number(line[2])));
    }
    // The distance from the atom centre varies only as much as the O is not a circle.
    expect(Math.max(...ends) - Math.min(...ends)).toBeLessThan(style.fontSize * 0.15);
    expect(Math.min(...ends)).toBeGreaterThan(style.fontSize * 0.35);
  });
});
