import { describe, expect, it } from 'vitest';
import { ferrocene } from '../src/examples';
import { addRing } from '../src/editor/sketch';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { Molecule, dist } from '../src/model/molecule';
import { PERSPECTIVE_TILT, hapticRing, isPerspective, setPerspective } from '../src/model/perspective';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

function ringBonds(m: Molecule, ring: number[]) {
  return ring.map((id, i) => m.bondBetween(id, ring[(i + 1) % ring.length])!);
}

describe('perspective η rings', () => {
  it('draws both Cp rings of ferrocene in perspective', () => {
    const m = ferrocene();
    for (const h of m.haptics.values()) {
      expect(isPerspective(m, h)).toBe(true);
      const ring = hapticRing(m, h)!;
      const xs = ring.map((id) => m.atom(id).x);
      const ys = ring.map((id) => m.atom(id).y);
      const width = Math.max(...xs) - Math.min(...xs);
      const height = Math.max(...ys) - Math.min(...ys);
      // Flattened along the Fe–ring axis.
      expect(height / width).toBeLessThan(0.5);
      expect(height / width).toBeGreaterThan(0.2);
      // The bold front edges lie on the near (lower) side of the ring.
      const cy = m.centroid(ring).y;
      for (const b of ringBonds(m, ring).filter((b) => b.stereo === 'bold')) {
        expect((m.atom(b.a).y + m.atom(b.b).y) / 2).toBeGreaterThan(cy);
      }
    }
    // Upper ring: one front edge (eclipsed view from the metal side); lower ring: front vertex with two bold edges.
    const counts = [...m.haptics.values()].map((h) => ringBonds(m, hapticRing(m, h)!).filter((b) => b.stereo === 'bold').length);
    expect(counts.sort()).toEqual([1, 2]);
  });

  it('switches back to a flat regular ring and again to perspective', () => {
    const m = ferrocene();
    const h = [...m.haptics.values()][0];
    const ring = hapticRing(m, h)!;
    const c0 = m.centroid(ring);
    expect(setPerspective(m, h, false)).toBe(true);
    expect(isPerspective(m, h)).toBe(false);
    for (const b of ringBonds(m, ring)) {
      expect(b.stereo).toBe('none');
      expect(dist(m.atom(b.a), m.atom(b.b))).toBeCloseTo(1, 6);
    }
    const c1 = m.centroid(ring);
    expect(c1.x).toBeCloseTo(c0.x, 6);
    expect(c1.y).toBeCloseTo(c0.y, 6);
    setPerspective(m, h, true);
    expect(isPerspective(m, h)).toBe(true);
    // The front edge is parallel to the screen and keeps the bond length.
    const front = ringBonds(m, ring).find((b) => b.stereo === 'bold')!;
    expect(dist(m.atom(front.a), m.atom(front.b))).toBeCloseTo(1, 6);
    expect(PERSPECTIVE_TILT).toBeGreaterThan(0);
  });

  it('moves substituents along radially (Cp*)', () => {
    const m = new Molecule();
    const fe = m.addAtom('Fe', 0, 0);
    const ring = addRing(m, 5, { center: { x: 0, y: -1.6 } });
    const methyls = ring.map((a) => {
      const me = m.addAtom('C', a.x + (a.x - 0) * 1.2, a.y + (a.y + 1.6) * 1.2);
      m.addBond(a.id, me.id);
      return me;
    });
    const h = m.addHaptic(fe.id, ring.map((a) => a.id));
    setPerspective(m, h, true);
    const c = m.centroid(ring.map((a) => a.id));
    for (const [i, a] of ring.entries()) {
      const me = methyls[i];
      // Outwards from the ring centre, same direction as the ring atom.
      const ra = { x: a.x - c.x, y: a.y - c.y };
      const rm = { x: me.x - a.x, y: me.y - a.y };
      expect(ra.x * rm.y - ra.y * rm.x).toBeCloseTo(0, 6);
      expect(ra.x * rm.x + ra.y * rm.y).toBeGreaterThan(0);
    }
  });

  it('is kept in .csz and does not change the chemistry', () => {
    const m = ferrocene();
    const back = parseCsz(serializeCsz(m)).molecule;
    for (const h of back.haptics.values()) expect(isPerspective(back, h)).toBe(true);
  });

  it('draws bold front edges and a gap in the η line behind them', () => {
    const m = ferrocene();
    const svg = renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true });
    expect(svg).toContain('<ellipse');
    // Three bold bands (one front edge above, two below) and the four side edges running back
    // from them as wedges.
    expect(svg.match(/<path d="M[^"]*Z" fill="#000000"/g)!.length).toBe(3 + 4);
    // Three plain ring bonds at the back, and the η lines: the upper one split in two by the front edge.
    expect((svg.match(/<line /g) ?? []).length).toBe(3 + 3);
  });

  it('rounds every corner of a bold band with round line ends and keeps them sharp with square ends', () => {
    const m = ferrocene();
    const svg = (cap: 'round' | 'butt') => renderBody(m, { style: { ...STYLES[0], lineCap: cap }, colors: 'mono', dativeArrows: true });
    const bands = (t: string) => t.match(/<path d="M[^"]*Z" fill="#000000"[^>]*>/g) ?? [];
    expect(bands(svg('round')).length).toBe(7);
    for (const b of bands(svg('round'))) expect(b).toContain('stroke-linejoin="round"');
    for (const b of bands(svg('butt'))) expect(b).not.toContain('stroke=');
  });

  it('closes the corners of square-ended lines with a mitre', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    m.addBond(a.id, m.addAtom('C', 1, 0).id);
    m.addBond(a.id, m.addAtom('C', -0.5, 0.87).id);
    const svg = (cap: 'round' | 'butt') => renderBody(m, { style: { ...STYLES[0], lineCap: cap }, colors: 'mono', dativeArrows: true });
    expect(svg('butt')).toMatch(/<path d="M[^"]*Z" fill="#000000"\/>/);
    expect(svg('round')).not.toMatch(/<path d="M[^"]*Z" fill/);
  });
});
