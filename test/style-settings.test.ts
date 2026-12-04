import { afterEach, describe, expect, it } from 'vitest';
import { applyStroke, setDrawingGeometry, snapAngle } from '../src/editor/sketch';
import { Molecule } from '../src/model/molecule';
import { renderBody, renderSvgDocument } from '../src/render/render';
import { fromUnit, normalizeStyle, STYLES, styleById, toUnit } from '../src/render/style';

const base = STYLES[0];
const render = (m: Molecule, patch: Record<string, unknown> = {}) =>
  renderBody(m, { style: normalizeStyle({ ...base, ...patch }), colors: 'mono', dativeArrows: true });

function ethanol(): Molecule {
  const m = new Molecule();
  const c1 = m.addAtom('C', 0, 0);
  const c2 = m.addAtom('C', 0.87, -0.5);
  const o = m.addAtom('O', 1.73, 0);
  m.addBond(c1.id, c2.id);
  m.addBond(c2.id, o.id);
  return m;
}

describe('style presets and validation', () => {
  it('has the journal presets including Beilstein', () => {
    expect(STYLES.map((s) => s.id)).toEqual(['acs', 'angew', 'nature', 'rsc', 'beilstein']);
    expect(styleById('beilstein')).toMatchObject({ bondLength: 11.5, lineWidth: 0.5, boldWidth: 1.6, fontSize: 8 });
  });
  it('fills in missing values and clamps nonsense', () => {
    const s = normalizeStyle({ bondLength: -4, fontFamily: 'x"><script>', chainAngle: 300 });
    expect(s.bondLength).toBe(3);
    expect(s.fontFamily).toBe(base.fontFamily);
    expect(s.chainAngle).toBe(180);
    expect(s.snapAngle).toBe(15);
  });
  it('converts lengths between pt, mm and px', () => {
    expect(toUnit(72, 'mm')).toBeCloseTo(25.4);
    expect(toUnit(72, 'px')).toBeCloseTo(96);
    expect(fromUnit(toUnit(14.4, 'mm'), 'mm')).toBeCloseTo(14.4);
  });
});

describe('style options in the renderer', () => {
  it('shows carbon labels: none, terminal CH3, all', () => {
    const m = ethanol();
    expect(render(m)).not.toContain('>C<');
    const terminal = render(m, { carbons: 'terminal' });
    expect(terminal.match(/>C</g)).toHaveLength(1);
    expect(render(m, { carbons: 'all' }).match(/>C</g)).toHaveLength(2);
  });
  it('can leave out the H of heteroatoms', () => {
    const m = ethanol();
    expect(render(m)).toContain('<tspan>H</tspan>');
    expect(render(m, { hetH: false })).not.toContain('<tspan>H</tspan>');
  });
  it('draws square line ends when asked', () => {
    const e = ethanol();
    expect(render(e, { lineCap: 'butt' })).toContain('stroke-linecap="butt"');
  });
  it('uses the sub-/superscript size of the style', () => {
    const m = new Molecule();
    m.addAtom('O', 0, 0);
    expect(render(m, { subScale: 0.5 })).toContain(`font-size="${base.fontSize * 0.5}"`);
  });
  it('scales an exported SVG document without changing the drawing', () => {
    const m = ethanol();
    const o = { style: base, colors: 'mono' as const, dativeArrows: true };
    const w = (svg: string) => Number(/width="([\d.]+)pt"/.exec(svg)![1]);
    const vb = (svg: string) => /viewBox="([^"]+)"/.exec(svg)![1];
    const one = renderSvgDocument(m, o);
    const two = renderSvgDocument(m, o, undefined, 2);
    expect(w(two)).toBeCloseTo(w(one) * 2, 1);
    expect(vb(two)).toBe(vb(one));
  });
});

describe('drawing geometry from the style', () => {
  afterEach(() => setDrawingGeometry(120, 15));
  it('snaps drawn bonds to the angle grid', () => {
    setDrawingGeometry(120, 30);
    expect((snapAngle((20 * Math.PI) / 180) * 180) / Math.PI).toBeCloseTo(30);
    setDrawingGeometry(120, 15);
    expect((snapAngle((20 * Math.PI) / 180) * 180) / Math.PI).toBeCloseTo(15);
  });
  it('builds chains with the chain angle', () => {
    const angleAt = (m: Molecule) => {
      const atoms = [...m.atoms.values()];
      const [a, b, c] = atoms;
      const v1 = { x: a.x - b.x, y: a.y - b.y };
      const v2 = { x: c.x - b.x, y: c.y - b.y };
      return (Math.acos((v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y))) * 180) / Math.PI;
    };
    const stroke = Array.from({ length: 40 }, (_, i) => ({ x: i * 0.1, y: 0 }));
    const m120 = new Molecule();
    applyStroke(m120, stroke, 'single');
    expect(angleAt(m120)).toBeCloseTo(120, 0);
    setDrawingGeometry(109.5, 15);
    const m109 = new Molecule();
    applyStroke(m109, stroke, 'single');
    expect(angleAt(m109)).toBeCloseTo(109.5, 0);
  });
});

describe('highlight sizes in the style', () => {
  it('have defaults per preset and can be changed', async () => {
    const { STYLES, normalizeStyle } = await import('../src/render/style');
    const { renderBody } = await import('../src/render/render');
    const { Molecule } = await import('../src/model/molecule');
    const acs = STYLES[0];
    expect(acs.bondHighlight).toBeCloseTo(14.4 * 0.286, 3);
    expect(acs.atomHighlight).toBeCloseTo(10 * 0.18, 3);
    // An older saved style without the values: derived from its own sizes.
    const old = normalizeStyle({ bondLength: 20, fontSize: 12 });
    expect(old.bondHighlight).toBeCloseTo(20 * 0.286, 3);
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    m.addBond(a.id, b.id, 1, { highlight: '#fff59d' });
    const svg = renderBody(m, { style: { ...acs, bondHighlight: 7 }, colors: 'mono', dativeArrows: true });
    expect(svg).toContain('stroke="#fff59d" stroke-width="7"');
  });
});
