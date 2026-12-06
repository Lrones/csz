import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { freestAngle, partialPosition, renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { parseCsz, serializeCsz } from '../src/io/csz';

const diff = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

describe('partial charge placement', () => {
  it('goes to the upper right of a free atom, away from the H of its label', () => {
    const m = new Molecule();
    const a = m.addAtom('Na', 0, 0, { partial: 'δ+' });
    expect(freestAngle(m, a)).toBe(-45);
    const w = m.addAtom('O', 5, 0, { partial: 'δ−' }); // H2O: H on the left
    expect(diff(freestAngle(m, w), 180)).toBeGreaterThan(90);
  });

  it('avoids the bonds', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0, { partial: 'δ+' });
    const o = m.addAtom('O', 1, 0); // bond to the right
    const x = m.addAtom('C', -0.5, -0.87); // bond to the upper left
    m.addBond(c.id, o.id, 2);
    m.addBond(c.id, x.id, 1);
    const ang = freestAngle(m, c);
    for (const b of [0, -120]) expect(diff(ang, b)).toBeGreaterThan(90);
  });

  it('keeps a fixed distance and a dragged direction, saved in .csz', () => {
    const m = new Molecule();
    const a = m.addAtom('O', 0, 0, { partial: 'δ−' });
    const s = STYLES[0];
    const r1 = Math.hypot(partialPosition(m, a, s).x, partialPosition(m, a, s).y);
    a.partialAngle = 135;
    const q = partialPosition(m, a, s);
    expect(Math.hypot(q.x, q.y)).toBeCloseTo(r1, 6);
    expect(q.x).toBeLessThan(0);
    expect(q.y).toBeGreaterThan(0);
    expect(parseCsz(serializeCsz(m)).molecule.atom(a.id).partialAngle).toBe(135);
    expect(renderBody(m, { style: s, colors: 'mono', dativeArrows: true })).toContain('δ−');
  });
});
