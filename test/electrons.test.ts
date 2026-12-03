import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { fromMolfileV3000, toMolfileV3000 } from '../src/io/molfile';
import { addRing } from '../src/editor/sketch';
import { formula, implicitHydrogens, lonePairCount } from '../src/model/chemistry';
import { Molecule } from '../src/model/molecule';
import { aromaticRings, chargeSeparated, electronSlots, renderBody, ringEllipse } from '../src/render/render';
import { ferrocene } from '../src/examples';
import { STYLES } from '../src/render/style';

const style = STYLES[0];
const render = (m: Molecule, extra = {}) => renderBody(m, { style, colors: 'mono', dativeArrows: true, ...extra });

describe('lone pairs and radicals', () => {
  it('counts lone pairs from valence electrons, bonds, charge and dative bonds', () => {
    const m = new Molecule();
    const o = m.addAtom('O', 0, 0); // water
    const n = m.addAtom('N', 3, 0); // ammonia
    const cl = m.addAtom('Cl', 6, 0, { charge: -1 });
    const pt = m.addAtom('Pt', 4, 0);
    m.addBond(n.id, pt.id, 1, { kind: 'dative' });
    expect(lonePairCount(m, o)).toBe(2);
    expect(lonePairCount(m, cl)).toBe(4);
    expect(lonePairCount(m, n)).toBe(0); // its pair forms the dative bond
    const c = m.addAtom('C', 9, 0);
    const o2 = m.addAtom('O', 10, 0);
    m.addBond(c.id, o2.id, 2);
    expect(lonePairCount(m, o2)).toBe(2);
    expect(lonePairCount(m, c)).toBe(0);
  });
  it('a radical takes one hydrogen: methyl radical CH3', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0, { radical: 1 });
    expect(implicitHydrogens(m, c)).toBe(3);
    expect(formula(m).formula).toBe('CH3');
    expect(render(m).match(/<circle[^>]*fill="#000"/g)).toHaveLength(1);
  });
  it('draws lone pairs as dots or bars only when switched on', () => {
    const m = new Molecule();
    m.addAtom('O', 0, 0);
    expect(render(m)).not.toMatch(/<circle[^>]*fill="#000"/);
    expect(render(m, { lonePairs: 'dots' }).match(/<circle[^>]*fill="#000"/g)).toHaveLength(4);
    expect(render(m, { lonePairs: 'bar' }).match(/<line[^>]*stroke="#000"/g)).toHaveLength(2);
    // An atom can switch its lone pairs on even when the view has them off.
    m.atom(1).lonePairs = true;
    expect(render(m).match(/<circle[^>]*fill="#000"/g)).toHaveLength(4);
  });
  it('keeps radicals and lone-pair overrides in .csz and radicals in MOL (RAD)', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0, { radical: 2 });
    const o = m.addAtom('O', 1, 0, { lonePairs: false });
    m.addBond(c.id, o.id);
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.atom(c.id).radical).toBe(2);
    expect(back.atom(o.id).lonePairs).toBe(false);
    expect(serializeCsz(back)).toBe(serializeCsz(m));
    expect([...fromMolfileV3000(toMolfileV3000(m)).atoms.values()][0].radical).toBe(2);
  });
});

describe('aromatic circles', () => {
  function benzene(): Molecule {
    const m = new Molecule();
    const ring = addRing(m, 6, { center: { x: 0, y: 0 } });
    ring.forEach((a, i) => (m.bondBetween(a.id, ring[(i + 1) % 6].id)!.order = (i % 2 ? 1 : 2) as 1 | 2));
    return m;
  }
  it('recognises Kekulé benzene and furan but not cyclohexene', () => {
    expect(aromaticRings(benzene())).toHaveLength(1);
    const furan = new Molecule();
    const r5 = addRing(furan, 5, { center: { x: 0, y: 0 } });
    r5[0].el = 'O';
    furan.bondBetween(r5[1].id, r5[2].id)!.order = 2;
    furan.bondBetween(r5[3].id, r5[4].id)!.order = 2;
    expect(aromaticRings(furan)).toHaveLength(1);
    const ene = new Molecule();
    const r6 = addRing(ene, 6, { center: { x: 0, y: 0 } });
    ene.bondBetween(r6[0].id, r6[1].id)!.order = 2;
    expect(aromaticRings(ene)).toHaveLength(0);
  });
  it('switches between circle and Kekulé lines', () => {
    const on = render(benzene());
    expect(on).toMatch(/<circle[^>]*fill="none"/);
    expect(on.match(/<line/g)).toHaveLength(6);
    const off = render(benzene(), { aromaticCircles: false });
    expect(off).not.toMatch(/<circle/);
    expect(off.match(/<line/g)).toHaveLength(9);
  });
});

describe('lone pair placement', () => {
  const deg = (a: number[]) => a.map((x) => Math.round(((((x * 180) / Math.PI) % 360) + 360) % 360));
  const rad = (d: number) => (d * Math.PI) / 180;
  it('puts the two pairs of a carbonyl O (bond down) left and right, like :O:', () => {
    expect(deg(electronSlots([rad(90)], 2))).toEqual([0, 180]);
  });
  it('puts the three pairs of a terminal halogen on the three free sides', () => {
    expect(deg(electronSlots([0], 3))).toEqual([270, 90, 180]);
  });
  it('keeps the pairs of an ether O off the sides crowded by its bonds', () => {
    expect(deg(electronSlots([rad(150), rad(30)], 2))).toEqual([270, 90]);
  });
  it('uses all four sides around a free ion', () => {
    expect(deg(electronSlots([], 4))).toEqual([270, 0, 90, 180]);
  });
  it('uses a corner only when the sides are taken', () => {
    expect(deg(electronSlots([0, rad(90), rad(180), rad(270)], 1))).toHaveLength(1);
    expect(deg(electronSlots([0, rad(90), rad(180), rad(270)], 1))[0] % 90).toBe(45);
  });
});

describe('lone pair drawing', () => {
  it('draws each pair as two dots at a fixed spacing, parallel to the side of the label', () => {
    const m = new Molecule();
    m.addAtom('O', 0, 0);
    const dots = [...render(m, { lonePairs: 'dots' }).matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)"[^>]*fill="#000"/g)].map((x) => [Number(x[1]), Number(x[2])]);
    expect(dots).toHaveLength(4);
    const spacing = (i: number) => Math.hypot(dots[i][0] - dots[i + 1][0], dots[i][1] - dots[i + 1][1]);
    expect(spacing(0)).toBeCloseTo(spacing(2), 6);
    // Top pair horizontal, bottom pair horizontal (water as a free atom: four sides).
    expect(dots[0][1]).toBeCloseTo(dots[1][1], 6);
  });
  it('can show a chosen number of lone pairs on an atom, kept in .csz', () => {
    const m = new Molecule();
    const o = m.addAtom('O', 0, 0, { lonePairCount: 1 });
    expect(render(m).match(/<circle[^>]*fill="#000"/g)).toHaveLength(2);
    expect(parseCsz(serializeCsz(m)).molecule.atom(o.id).lonePairCount).toBe(1);
    o.lonePairs = false; // hide wins
    expect(render(m)).not.toMatch(/<circle[^>]*fill="#000"/);
  });
});

describe('η rings without aromatic circles', () => {
  const count = (svg: string, re: RegExp) => (svg.match(re) ?? []).length;
  it('draws dashed lines from Fe to all ten Cp carbons', () => {
    const svg = render(ferrocene(), { aromaticCircles: false, hapticStyle: 'dashed' });
    expect(count(svg, /stroke-dasharray/g)).toBe(10);
    expect(count(svg, /<circle/g)).toBe(0);
  });
  it('keeps the circle and one line per ring when circles are on', () => {
    const svg = render(ferrocene());
    expect(count(svg, /stroke-dasharray/g)).toBe(0);
    expect(count(svg, /<circle/g)).toBe(2);
  });
  it('charge-separated: Fe2+ and two cyclopentadienide rings with two C=C each', () => {
    const m = ferrocene();
    const ionic = chargeSeparated(m)!;
    expect(ionic.mol.haptics.size).toBe(0);
    expect([...ionic.mol.bonds.values()].filter((b) => b.order === 2)).toHaveLength(4);
    expect([...ionic.mol.atoms.values()].find((a) => a.el === 'Fe')!.charge).toBe(2);
    expect(ionic.centres).toHaveLength(2);
    expect(m.haptics.size).toBe(2); // the drawing itself is unchanged
    const svg = render(m, { aromaticCircles: false }); // charge-separated is the default
    expect(count(svg, />−</g)).toBe(2);
    expect(svg).toContain('2+');
  });
});

describe('aromatic ring in a distorted ring', () => {
  const hexagon = (sx = 1, sy = 1) =>
    Array.from({ length: 6 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 3) * sx, y: Math.sin((i * Math.PI) / 3) * sy }));
  it('is the usual circle in a regular ring', () => {
    const e = ringEllipse(hexagon())!;
    expect(e.rx).toBeCloseTo(Math.cos(Math.PI / 6) * 0.62, 6);
    expect(e.ry).toBeCloseTo(e.rx, 6);
  });
  it('becomes an ellipse following the vertices, clear of every edge', () => {
    const pts = hexagon(1.6, 0.8);
    const e = ringEllipse(pts)!;
    expect(e.rx / e.ry).toBeGreaterThan(1.5);
    // Every edge keeps its distance: sample the ellipse and check it stays inside the polygon.
    const t = (e.angle * Math.PI) / 180;
    for (let k = 0; k < 72; k++) {
      const a = (k * Math.PI) / 36;
      const x = e.cx + e.rx * Math.cos(a) * Math.cos(t) - e.ry * Math.sin(a) * Math.sin(t);
      const y = e.cy + e.rx * Math.cos(a) * Math.sin(t) + e.ry * Math.sin(a) * Math.cos(t);
      for (let i = 0; i < 6; i++) {
        const [p, q] = [pts[i], pts[(i + 1) % 6]];
        expect((q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x)).toBeGreaterThan(0);
      }
    }
  });
  it('a non-convex benzene shows its double bonds instead of the circle', () => {
    const m = new Molecule();
    const ring = addRing(m, 6, { center: { x: 0, y: 0 } });
    ring.forEach((a, i) => (m.bondBetween(a.id, ring[(i + 1) % 6].id)!.order = i % 2 ? 1 : 2));
    const regular = render(m);
    expect((regular.match(/<circle/g) ?? []).length).toBe(1);
    // Push one corner into the ring: no longer convex.
    ring[0].x *= -0.1;
    ring[0].y *= -0.1;
    const svg = render(m);
    expect(svg).not.toMatch(/<circle|<ellipse/);
    expect((svg.match(/<line/g) ?? []).length).toBe(9);
  });
  it('is dropped for a non-convex ring', () => {
    const pts = hexagon();
    pts[0] = { x: -0.2, y: 0 };
    expect(ringEllipse(pts)).toBeNull();
  });
});

describe('per-ring aromatic circle', () => {
  const benzene = () => {
    const m = new Molecule();
    const ring = addRing(m, 6, { center: { x: 0, y: 0 } });
    ring.forEach((a, i) => (m.bondBetween(a.id, ring[(i + 1) % 6].id)!.order = (i % 2 ? 1 : 2) as 1 | 2));
    return m;
  };
  it('a ring can force its circle off or on against the global option, and .csz keeps it', () => {
    const m = benzene();
    const ring = m.rings()[0];
    const set = (v: boolean | undefined) => ring.forEach((id, i) => (m.bondBetween(id, ring[(i + 1) % ring.length])!.aroCircle = v));
    const circles = (o: boolean) => (renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true, aromaticCircles: o }).match(/<(circle|ellipse) /g) ?? []).length;
    expect(circles(true)).toBe(1);
    set(false);
    expect(circles(true)).toBe(0);
    set(true);
    expect(circles(false)).toBe(1);
    const back = parseCsz(serializeCsz(m)).molecule;
    expect([...back.bonds.values()].every((b) => b.aroCircle === true)).toBe(true);
  });
});
