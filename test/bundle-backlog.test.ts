import { describe, expect, it } from 'vitest';
import { parseCdxml, toCdxml } from '../src/io/cdxml';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { mirrorObjects } from '../src/editor/align';
import { applyStereo, dragRotation, placeAtoms, rotateAbout, startDepths, stereoStart } from '../src/editor/rotate3d';
import { Molecule, partsOf } from '../src/model/molecule';
import { arrowShapeSvg } from '../src/render/arrows';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

const style = STYLES[0];

describe('reversible and open-equilibrium arrows', () => {
  it('draw two opposite arrows: full filled heads, or single open barbs', () => {
    const m = new Molecule();
    const rev = m.addArrow('reversible', 0, 0, 3, 0);
    const eq = m.addArrow('equilibriumOpen', 0, 2, 3, 2);
    expect(partsOf(rev)).toMatchObject({ head: 'filled', tail: 'filled', lines: 2 });
    expect(partsOf(eq)).toMatchObject({ head: 'halfOpen', tail: 'halfOpen', lines: 2 });
    const r = arrowShapeSvg(rev, style);
    // Two shafts and two filled heads.
    expect(r.match(/fill="#000"/g)?.length).toBe(2);
    const e = arrowShapeSvg(eq, style);
    // No filled shape at all: two shafts and two single strokes.
    expect(e).not.toMatch(/fill="#000"/);
    expect(e.match(/<path/g)?.length).toBe(4);
  });

  it('survive .csz and CDXML round trips', () => {
    const m = new Molecule();
    m.addAtom('C', 0, 0);
    const rev = m.addArrow('reversible', 1, 0, 4, 0);
    const eq = m.addArrow('equilibriumOpen', 1, 2, 4, 2);
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.arrows.get(rev.id)!.kind).toBe('reversible');
    expect(back.arrows.get(eq.id)!.kind).toBe('equilibriumOpen');
    const cd = parseCdxml(toCdxml(m, { style }), style);
    const kinds = [...cd.arrows.values()].map((a) => a.kind).sort();
    expect(kinds).toEqual(['equilibriumOpen', 'reversible']);
  });
});

describe('mirror of a selected part', () => {
  it('turns only the selected substituent, about the atom that joins it to the rest', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    const c = m.addAtom('C', 1.5, -0.87);
    const d = m.addAtom('O', 2.5, -0.87);
    m.addBond(a.id, b.id, 1);
    m.addBond(b.id, c.id, 1);
    m.addBond(c.id, d.id, 1);
    expect(mirrorObjects(m, style, { atoms: [b.id, c.id, d.id], arrows: [], texts: [], shapes: [] }, 'x')).toBe(true);
    expect(a.x).toBe(0);
    expect(b.x).toBeCloseTo(1, 9);
    expect(c.x).toBeCloseTo(0.5, 9);
    expect(d.x).toBeCloseTo(-0.5, 9);
  });
});

describe('inner line of a double bond', () => {
  it('keeps a gap to the neighbouring bonds in cyclopropene', () => {
    const m = new Molecule();
    const p = [m.addAtom('C', 0, 0), m.addAtom('C', 1, 0), m.addAtom('C', 0.5, -0.866)];
    m.addBond(p[0].id, p[1].id, 2);
    m.addBond(p[1].id, p[2].id, 1);
    m.addBond(p[2].id, p[0].id, 1);
    const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true });
    const k = style.bondLength;
    // The inner line is the one off the bond axis (y ≠ 0, inside the ring: y < 0).
    const lines = [...svg.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"/g)].map((x) => x.slice(1).map(Number));
    const inner = lines.find((l) => l[1] < -0.5 && Math.abs(l[1] - l[3]) < 1e-6);
    expect(inner).toBeDefined();
    // Distance of its left end from the bond 0 → 2 (60°), minus both half widths.
    const [x, y] = [inner![0], inner![1]];
    const dist = Math.abs(x * Math.sin(Math.PI / 3) + y * Math.cos(Math.PI / 3));
    expect(dist - style.lineWidth).toBeGreaterThan(Math.max(style.lineWidth * 0.6, k * 0.03) - 1e-6);
  });
});

describe('pseudo-3D rotation', () => {
  it('turns about an in-plane axis and projects back: 90° squeezes, 180° mirrors and swaps wedges', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const f = m.addAtom('F', 1, 0);
    const o = m.addAtom('O', -0.5, 0.87);
    const w = m.addBond(c.id, f.id, 1, { stereo: 'wedge' });
    m.addBond(c.id, o.id, 1);
    const ids = [c.id, f.id, o.id];
    const start = startDepths(m, ids);
    // The wedge's terminal wide end starts in front.
    expect(start.get(f.id)!.z).toBeGreaterThan(0);
    const st = stereoStart(m, new Set(ids));
    const axis = { x: 0, y: 1 };
    const turn = (deg: number) => {
      const pos = new Map([...start].map(([id, q]) => [id, rotateAbout(q, { x: 0, y: 0 }, axis, (deg * Math.PI) / 180)]));
      placeAtoms(m, pos);
      applyStereo(m, st, rotateAbout({ x: 0, y: 0, z: 1 }, { x: 0, y: 0 }, axis, (deg * Math.PI) / 180).z);
    };
    turn(180);
    expect(o.x).toBeCloseTo(0.5, 6);
    expect(o.y).toBeCloseTo(0.87, 6);
    expect(w.stereo).toBe('hash');
    turn(0);
    expect(w.stereo).toBe('wedge');
    expect(f.z).toBeCloseTo(0.75, 6);
    expect(dragRotation(100, 3).axis).toEqual({ x: -0, y: 1 });
  });

  it('keeps the depth in .csz', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    a.z = 0.5;
    expect(parseCsz(serializeCsz(m)).molecule.atom(a.id).z).toBe(0.5);
  });
});

describe('property label', () => {
  it('keeps the structure it describes through .csz and a paste', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const t = m.addText(0, 1, 'C');
    t.describes = [a.id];
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.texts.get(t.id)!.describes).toEqual([a.id]);
    const n = new Molecule();
    n.addAtom('O', 5, 5);
    n.merge(back, 1, 0);
    const pasted = [...n.texts.values()][0];
    const c = [...n.atoms.values()].find((x) => x.el === 'C')!;
    expect(pasted.describes).toEqual([c.id]);
  });
});

describe('bold bond at a branched atom', () => {
  it('leaves the other bonds plain lines (no pseudo-wedges at a spiro atom)', () => {
    const m = new Molecule();
    const s = m.addAtom('C', 0, 0);
    const ring = [s, m.addAtom('C', -0.95, -0.31), m.addAtom('C', -0.59, -1.12), m.addAtom('C', 0.59, -1.12), m.addAtom('C', 0.95, -0.31)];
    for (let i = 0; i < 5; i++) m.addBond(ring[i].id, ring[(i + 1) % 5].id, 1);
    const t1 = m.addAtom('C', -0.5, 0.87);
    const t2 = m.addAtom('C', 0.5, 0.87);
    m.addBond(s.id, t1.id, 1);
    m.addBond(s.id, t2.id, 1);
    m.addBond(t1.id, t2.id, 1);
    const u = m.addAtom('C', 0, -0.6);
    m.addBond(s.id, u.id, 1, { stereo: 'bold' });
    const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true });
    // Eight normal bonds, each a plain stroked line.
    expect(svg.match(/<line /g)?.length).toBe(8);
  });
});

describe('two bold bonds at a branched atom', () => {
  it('meet in a bevel, without a spike beyond the atom', () => {
    const m = new Molecule();
    const s = m.addAtom('C', 0, 0);
    const l = m.addAtom('C', -0.5, 0.866);
    const r = m.addAtom('C', 0.5, 0.866);
    m.addBond(s.id, l.id, 1);
    m.addBond(s.id, r.id, 1, { stereo: 'bold' });
    m.addBond(l.id, r.id, 1, { stereo: 'bold' });
    const q = m.addAtom('C', 0.81, 1.82);
    m.addBond(r.id, q.id, 1);
    const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true });
    const k = style.bondLength;
    const xs = [...svg.matchAll(/<path d="([^"]+)"/g)].flatMap((x) => [...x[1].matchAll(/([-\d.]+)[ ,]([-\d.]+)/g)].map((p) => Number(p[1])));
    expect(Math.max(...xs)).toBeLessThan(0.5 * k + style.boldWidth / 2);
  });
});
