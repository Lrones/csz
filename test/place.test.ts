import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { ATTACH_STEP, attachStep, placeBond, placePart, placeRing, snapAngle } from '../src/editor/place';

const deg = (r: number) => Math.round((r * 180) / Math.PI);
const angleOf = (m: Molecule, a: number, b: number) => deg(Math.atan2(m.atom(b).y - m.atom(a).y, m.atom(b).x - m.atom(a).x));

describe('placing with an aimed attachment angle', () => {
  it('the attachment step gets finer when zoomed in', () => {
    expect(deg(attachStep(1))).toBe(30);
    expect(deg(attachStep(2))).toBe(15);
    expect(deg(attachStep(4))).toBe(5);
  });

  it('snaps angles to the 30° grid', () => {
    expect(deg(snapAngle((44 * Math.PI) / 180))).toBe(30);
    expect(deg(snapAngle((46 * Math.PI) / 180))).toBe(60);
    expect(deg(ATTACH_STEP)).toBe(30);
  });

  it('a bond from an atom turns in 30° steps from the free direction', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const [, b0] = placeBond(m.clone(), a.id, a, 'single');
    const base = m.clone();
    const [, t0] = placeBond(base, a.id, a, 'single', { angle: 0 });
    const turned = m.clone();
    const [, t2] = placeBond(turned, a.id, a, 'single', { angle: 2 * ATTACH_STEP });
    expect(b0.id).toBe(t0.id);
    expect(angleOf(turned, a.id, t2.id) - angleOf(base, a.id, t0.id)).toBe(60);
  });

  it('a bond aimed by a drag points towards it on the grid', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const [, b] = placeBond(m, a.id, a, 'single', { towards: { x: -2, y: 0.1 } });
    expect(Math.abs(angleOf(m, a.id, b.id))).toBe(180);
  });

  it('a ring on a bond goes to the other side with an odd turn or a drag across', () => {
    const make = () => {
      const m = new Molecule();
      const a = m.addAtom('C', 0, 0);
      const b = m.addAtom('C', 1, 0);
      const bond = m.addBond(a.id, b.id);
      return { m, bond };
    };
    const side = (m: Molecule) => Math.sign([...m.atoms.values()].reduce((s, x) => s + x.y, 0));
    const r0 = make();
    placeRing(r0.m, 6, false, { type: 'bond', id: r0.bond.id }, { x: 0.5, y: 0 });
    const r1 = make();
    placeRing(r1.m, 6, false, { type: 'bond', id: r1.bond.id }, { x: 0.5, y: 0 }, { flip: true });
    expect(side(r1.m)).toBe(-side(r0.m));
    const r2 = make();
    placeRing(r2.m, 6, false, { type: 'bond', id: r2.bond.id }, { x: 0.5, y: 0 }, { towards: { x: 0.5, y: -side(r0.m) } });
    expect(side(r2.m)).toBe(-side(r0.m));
  });

  it('a ring on an atom leaves it in the aimed direction; unsaturated rings alternate', () => {
    const m = new Molecule();
    const v = m.addAtom('C', 0, 0);
    const atoms = placeRing(m, 6, true, { type: 'atom', id: v.id }, v, { towards: { x: 3, y: 0 } });
    expect(atoms[0].id).toBe(v.id);
    const cx = atoms.reduce((s, a) => s + a.x, 0) / 6;
    const cy = atoms.reduce((s, a) => s + a.y, 0) / 6;
    expect(cx).toBeGreaterThan(0.9);
    expect(Math.abs(cy)).toBeLessThan(1e-9);
    expect([...m.bonds.values()].filter((b) => b.order === 2)).toHaveLength(3);
  });

  it('a free ring turns about its centre', () => {
    const m = new Molecule();
    const atoms = placeRing(m, 6, false, null, { x: 0, y: 0 }, { angle: ATTACH_STEP });
    // Standard: a vertex at the top (−90°); one step later at −60°.
    expect(deg(Math.atan2(atoms[0].y, atoms[0].x))).toBe(-60);
  });

  it('a template is centred on the click and turned', () => {
    const part = new Molecule();
    const a = part.addAtom('C', 10, 10);
    const b = part.addAtom('O', 11, 10);
    part.addBond(a.id, b.id);
    const m = new Molecule();
    const ids = placePart(m, part, { x: 0, y: 0 }, { angle: 3 * ATTACH_STEP });
    expect(ids).toHaveLength(2);
    const [p, q] = ids.map((id) => m.atom(id));
    expect((p.x + q.x) / 2).toBeCloseTo(0);
    expect((p.y + q.y) / 2).toBeCloseTo(0);
    expect(Math.abs(p.x - q.x)).toBeLessThan(1e-9); // turned by 90°
    expect(part.atom(a.id).x).toBe(10); // the template itself stays as it is
  });
});
