import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { hSide, hydrogenPosition, labelBox, labelPartPositions, renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { parseCsz, serializeCsz } from '../src/io/csz';

const style = STYLES[0];

/** CH3–NH–CH3 drawn flat: H goes up or down automatically. */
function amine(): { m: Molecule; n: number } {
  const m = new Molecule();
  const c1 = m.addAtom('C', -0.87, 0.5);
  const n = m.addAtom('N', 0, 0);
  const c2 = m.addAtom('C', 0.87, 0.5);
  m.addBond(c1.id, n.id);
  m.addBond(n.id, c2.id);
  return { m, n: n.id };
}

describe('H of a label placed by hand', () => {
  it('puts the H on the chosen side', () => {
    const { m, n } = amine();
    const a = m.atom(n);
    const angle = { left: 180, right: 0, up: -90, down: 90 } as const;
    for (const side of ['left', 'right', 'up', 'down'] as const) {
      a.hAngle = angle[side];
      expect(hSide(m, a)).toBe(side);
      const q = hydrogenPosition(m, a, style)!;
      if (side === 'left') expect(q.x).toBeLessThan(a.x);
      if (side === 'right') expect(q.x).toBeGreaterThan(a.x);
      if (side === 'up') expect(q.y).toBeLessThan(a.y);
      if (side === 'down') expect(q.y).toBeGreaterThan(a.y);
    }
  });

  it('keeps bonds clear of an H put where a bond comes in', () => {
    const { m, n } = amine();
    m.atom(n).hAngle = 180;
    expect(labelBox(m, m.atom(n), style)!.extras?.length).toBe(1);
    expect(renderBody(m, { style, colors: 'mono', dativeArrows: true })).toContain('>H<');
  });

  it('writes H in front of the mass number when H is on the left (H¹⁵N)', () => {
    const { m, n } = amine();
    const a = m.atom(n);
    a.hAngle = 180;
    const plain = hydrogenPosition(m, a, style)!;
    a.isotope = 15;
    expect(hydrogenPosition(m, a, style)!.x).toBeLessThan(plain.x);
  });

  it('has no H position for atoms without H in the label', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const o = m.addAtom('O', 1, 0);
    m.addBond(c.id, o.id, 2);
    expect(hydrogenPosition(m, m.atom(o.id), style)).toBeNull();
  });

  it('keeps the side in .csz files', () => {
    const { m, n } = amine();
    Object.assign(m.atom(n), { hAngle: 90, chargeAngle: 30, isoAngle: -120, charge: 1, isotope: 15 });
    const back = parseCsz(serializeCsz(m)).molecule.atom(n);
    expect([back.hAngle, back.chargeAngle, back.isoAngle]).toEqual([90, 30, -120]);
  });

  it('puts H, charge and mass number at any angle, clear of the symbol', () => {
    const { m, n } = amine();
    const a = m.atom(n);
    Object.assign(a, { charge: 1, isotope: 15 });
    for (const deg of [45, 135, -30, -150]) {
      Object.assign(a, { hAngle: deg, chargeAngle: deg + 90, isoAngle: deg - 90 });
      for (const q of labelPartPositions(m, a, style)) {
        const want = ({ H: deg, charge: deg + 90, iso: deg - 90, label: 0 } as const)[q.part];
        const got = (Math.atan2(q.y - a.y, q.x - a.x) * 180) / Math.PI;
        expect(Math.abs(((got - want + 540) % 360) - 180)).toBeLessThan(1);
        // Outside the symbol: farther than half a font size.
        expect(Math.hypot(q.x - a.x, q.y - a.y) * style.bondLength).toBeGreaterThan(style.fontSize * 0.5);
      }
    }
    expect(renderBody(m, { style, colors: 'mono', dativeArrows: true })).toContain('>15<');
  });
});

describe('group labels turned round the head atom', () => {
  const ester = (labelAngle?: number, labelMode?: 'line' | 'side') => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const g = m.addAtom('C', 1, 0, { abbr: 'CO2Et', labelAngle, labelMode });
    m.addBond(c.id, g.id);
    return { m, g };
  };

  it('splits the label into units and keeps H with its atom', async () => {
    const { placedGroupUnits } = await import('../src/render/render');
    const { m, g } = ester(90, 'line');
    const units = placedGroupUnits(m, g, style)!;
    expect(units.map((u) => u.runs.map((r) => r.text).join(''))).toEqual(['C', 'O2', 'Et']);
    // In a line downwards: each unit below the one before, without overlap.
    for (let i = 1; i < units.length; i++) expect(units[i].y1).toBeGreaterThanOrEqual(units[i - 1].y2 - 1e-6);
    const h = new Molecule();
    const c = h.addAtom('C', 0, 0);
    const x = h.addAtom('C', 1, 0, { abbr: 'CH2CH2OH', labelAngle: 0 });
    h.addBond(c.id, x.id);
    expect(placedGroupUnits(h, x, style)!.map((u) => u.runs.map((r) => r.text).join(''))).toEqual(['CH2', 'CH2', 'OH']);
  });

  it('sideways: the first unit at the angle, the rest on its line', async () => {
    const { placedGroupUnits } = await import('../src/render/render');
    const { m, g } = ester(-60);
    const [head, o2, et] = placedGroupUnits(m, g, style)!;
    expect(o2.y2).toBeLessThan(head.y2);
    expect(et.cy).toBeCloseTo(o2.cy, 6);
    expect(et.tx).toBeCloseTo(o2.tx + o2.tw, 6);
    expect(renderBody(m, { style, colors: 'mono', dativeArrows: true })).toContain('data-abbr="CO2Et"');
  });

  it('keeps the layout in .csz files', () => {
    const { m, g } = ester(45, 'line');
    const back = parseCsz(serializeCsz(m)).molecule.atom(g.id);
    expect([back.labelAngle, back.labelMode]).toEqual([45, 'line']);
  });

  it('keeps the same clearance between units at every angle', async () => {
    const { placedGroupUnits } = await import('../src/render/render');
    const gaps: number[] = [];
    for (const deg of [0, 30, 60, 90, 150, -120]) {
      const { m, g } = ester(deg, 'line');
      const u = placedGroupUnits(m, g, style)!;
      for (let i = 1; i < u.length; i++) {
        const dx = Math.max(0, u[i].x1 - u[i - 1].x2, u[i - 1].x1 - u[i].x2);
        const dy = Math.max(0, u[i].y1 - u[i - 1].y2, u[i - 1].y1 - u[i].y2);
        gaps.push(Math.hypot(dx, dy));
      }
    }
    for (const gp of gaps) expect(gp).toBeCloseTo(gaps[0], 2);
  });
});
