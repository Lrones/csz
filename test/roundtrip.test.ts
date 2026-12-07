import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { fromMolfileV3000, toMolfileV3000 } from '../src/io/molfile';
import { cszMetadata, extractCszFromSvg } from '../src/io/svg-embed';
import { Molecule } from '../src/model/molecule';
import { formula } from '../src/model/chemistry';
import { renderBody, renderSvgDocument } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { addRing } from '../src/editor/sketch';

/** A drawing that exercises every model feature: charge, isotope, partial charge, stereo, dative, η5. */
function sample(): Molecule {
  const m = new Molecule();
  const fe = m.addAtom('Fe', 3, 0, { charge: 1 });
  const ring = addRing(m, 5, { center: { x: 3, y: -1.6 } });
  m.addHaptic(fe.id, ring.map((a) => a.id));
  const c1 = m.addAtom('C', 0, 0, { isotope: 13 });
  const c2 = m.addAtom('C', 0.87, 0.5);
  const o = m.addAtom('O', -0.87, 0.5, { partial: 'δ−' });
  const n = m.addAtom('N', 1.8, 0.4);
  m.addBond(c1.id, c2.id, 1, { stereo: 'wedge' });
  m.addBond(c1.id, o.id, 2);
  m.addBond(c2.id, n.id);
  m.addBond(n.id, fe.id, 1, { kind: 'dative' });
  return m;
}

/** Order-independent description of the structure. */
function signature(m: Molecule): string[] {
  const atom = (id: number) => {
    const a = m.atom(id);
    return `${a.isotope ?? ''}${a.el}${a.charge || ''}`;
  };
  const bonds = [...m.bonds.values()].map((b) => `${atom(b.a)}-${b.order}${b.kind}${b.stereo}-${atom(b.b)}`);
  const haptics = [...m.haptics.values()].map((h) => `${atom(h.metal)}:eta${h.atoms.length}`);
  return [...bonds, ...haptics].sort();
}

describe('.csz round-trip', () => {
  it('keeps every atom and bond property', () => {
    const m = sample();
    const { molecule, settings } = parseCsz(serializeCsz(m, { style: 'acs' }));
    expect(settings).toEqual({ style: 'acs' });
    expect(serializeCsz(molecule)).toBe(serializeCsz(m));
  });
  it('rejects foreign JSON', () => {
    expect(() => parseCsz('{"format":"other"}')).toThrow();
  });
});

describe('Molfile V3000 round-trip', () => {
  it('keeps structure, dative and η bonds, isotopes, charges and stereo', () => {
    const m = sample();
    const back = fromMolfileV3000(toMolfileV3000(m));
    expect(signature(back)).toEqual(signature(m));
    expect(formula(back).formula).toBe(formula(m).formula);
    // Coordinates survive (normalised to bond length 1, same orientation).
    const a = [...m.atoms.values()][0];
    const b = [...back.atoms.values()][0];
    expect(b.x).toBeCloseTo(a.x * 1, 1);
    expect(b.y).toBeCloseTo(a.y * 1, 1);
  });
});

describe('SVG export with embedded CSZ', () => {
  it('reopens the exact drawing from the SVG', () => {
    const m = sample();
    const json = serializeCsz(m);
    const svg = renderSvgDocument(m, { style: STYLES[0], colors: 'jmol', dativeArrows: true }, cszMetadata(json));
    expect(svg).toContain('<svg');
    expect(extractCszFromSvg(svg)).toBe(json);
    expect(extractCszFromSvg('<svg></svg>')).toBeNull();
  });
});

import { cycleDoubleBondPosition } from '../src/editor/sketch';
import { doubleBondPlacement } from '../src/render/render';

describe('double bond placement', () => {
  it('cycles one side -> centred -> other side and survives .csz round-trips', () => {
    const m = new Molecule();
    const ring = addRing(m, 6, { center: { x: 0, y: 0 } });
    const b = m.bondBetween(ring[0].id, ring[1].id)!;
    b.order = 2;
    const auto = doubleBondPlacement(m, b);
    expect(Math.abs(auto)).toBe(1); // inside the ring by default
    const seen = [auto];
    for (let i = 0; i < 3; i++) {
      cycleDoubleBondPosition(b, doubleBondPlacement(m, b));
      seen.push(doubleBondPlacement(m, b));
    }
    expect(new Set(seen.slice(0, 3))).toEqual(new Set([1, 0, -1]));
    expect(seen[3]).toBe(seen[0]);
    cycleDoubleBondPosition(b, doubleBondPlacement(m, b)); // -> centred (or other side)
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.bonds.get(b.id)!.position).toBe(b.position);
  });
});

describe('wedges and bond colours', () => {
  const style = STYLES[0];
  it('a wedge starts exactly as wide as a normal line', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    m.addBond(a.id, b.id, 1, { stereo: 'wedge' });
    const svg = renderSvgDocument(m, { style, colors: 'mono', dativeArrows: true });
    const nums = svg.match(/<path d="M([\d.-]+) ([\d.-]+) L[\d.-]+ [\d.-]+ L[\d.-]+ [\d.-]+ L([\d.-]+) ([\d.-]+) Z"/)!.slice(1).map(Number);
    expect(Math.abs(nums[1] - nums[3])).toBeCloseTo(style.lineWidth, 1);
  });
  it('bonds stay black with element colours unless an atom or the bond asks for colour', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const o = m.addAtom('O', 1, 0);
    const bond = m.addBond(c.id, o.id);
    const red = (mol: Molecule) => (renderSvgDocument(mol, { style, colors: 'jmol', dativeArrows: true }).match(/<line[^>]*stroke="#(?!000000)/g) ?? []).length;
    expect(red(m)).toBe(0);
    o.colorBonds = 'half';
    expect(red(m)).toBe(1);
    bond.colored = 'no';
    expect(red(m)).toBe(0);
    o.colorBonds = undefined;
    bond.colored = 'half';
    expect(red(m)).toBe(1);
    expect(parseCsz(serializeCsz(m)).molecule.bonds.get(bond.id)!.colored).toBe('half');
    // 'full': the whole bond in the atom's colour.
    bond.colored = undefined;
    o.colorBonds = 'full';
    const black = (mol: Molecule) => (renderSvgDocument(mol, { style, colors: 'jmol', dativeArrows: true }).match(/<line[^>]*stroke="#000000"/g) ?? []).length;
    expect([red(m), black(m)]).toEqual([1, 0]);
    expect(parseCsz(serializeCsz(m)).molecule.atom(o.id).colorBonds).toBe('full');
    // Both ends full: the heteroatom wins over carbon.
    bond.colored = 'full';
    expect([red(m), black(m)]).toEqual([1, 0]);
    // Early prototype files stored booleans.
    const legacy = serializeCsz(m).replace('"colorBonds": "full"', '"colorBonds": true').replace('"colored": "full"', '"colored": false');
    const back = parseCsz(legacy).molecule;
    expect(back.atom(o.id).colorBonds).toBe('half');
    expect(back.bonds.get(bond.id)!.colored).toBe('no');
  });
});

import { implicitHydrogens } from '../src/model/chemistry';
import { analyse } from '../src/chem/rdkit';

describe('dashed and dotted bonds', () => {
  /** Water dimer: O–H···O hydrogen bond. */
  function dimer(kind: 'dashed' | 'dotted'): { m: Molecule; hb: number } {
    const m = new Molecule();
    const o1 = m.addAtom('O', 0, 0);
    const h = m.addAtom('H', 1, 0);
    const o2 = m.addAtom('O', 2, 0);
    m.addBond(o1.id, h.id);
    const hb = m.addBond(h.id, o2.id, 1, { kind });
    return { m, hb: hb.id };
  }
  it('do not count towards valence and are not part of the SMILES', async () => {
    const { m } = dimer('dashed');
    expect(formula(m).formula).toBe('H4O2');
    expect([...m.atoms.values()].map((a) => implicitHydrogens(m, a))).toEqual([1, 0, 2]);
    expect((await analyse(m))!.smiles).toBe('O.[H]O');
  });
  it('render as dashes or dots and survive .csz; MOL keeps them as hydrogen bonds', () => {
    const style = STYLES[0];
    for (const kind of ['dashed', 'dotted'] as const) {
      const { m, hb } = dimer(kind);
      expect(renderSvgDocument(m, { style, colors: 'mono', dativeArrows: true })).toContain('stroke-dasharray');
      expect(parseCsz(serializeCsz(m)).molecule.bonds.get(hb)!.kind).toBe(kind);
      const back = fromMolfileV3000(toMolfileV3000(m));
      expect([...back.bonds.values()].map((b) => b.kind).sort()).toEqual(['covalent', 'dashed']);
    }
  });
});

import { defaultElementColor, elementColor, setCustomElementColors } from '../src/model/elements';

describe('bold bonds and custom element colours', () => {
  it('draws a bold bond with the bold width and keeps it in .csz', () => {
    // Square line ends: the outline is the exact band (round ends stroke a narrower one).
    const style = { ...STYLES[0], lineCap: 'butt' as const };
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    const bond = m.addBond(a.id, b.id, 1, { stereo: 'bold' });
    const poly = (mol: Molecule) => {
      const d = renderBody(mol, { style, colors: 'mono', dativeArrows: true }).match(/<path d="M([^"]+) Z" fill/)![1];
      return d.split(' L').map((q) => q.split(' ').map(Number));
    };
    // Isolated: a plain band of the bold width.
    const pts = poly(m);
    expect(Math.abs(pts[0][1] - pts[3][1])).toBeCloseTo(Math.max(style.boldWidth, style.lineWidth), 1);
    expect(parseCsz(serializeCsz(m)).molecule.bonds.get(bond.id)!.stereo).toBe('bold');
    // With a neighbour at 120°, the end is mitred: both corners lie on the neighbour's outline
    // (half a line width from its centre), one on each side of it.
    const c = m.addAtom('C', -0.5, -0.866);
    m.addBond(a.id, c.id);
    const side = (x: number, y: number) => x * 0.866 - y * 0.5;
    const [p0, p3] = [poly(m)[0], poly(m)[3]];
    for (const [x, y] of [p0, p3]) expect(Math.abs(side(x, y))).toBeCloseTo(style.lineWidth / 2, 2);
    expect(Math.sign(side(p0[0], p0[1]))).not.toBe(Math.sign(side(p3[0], p3[1])));
  });
  it('uses custom element colours with element colours only', () => {
    setCustomElementColors({ O: '#00AA00', C: '#333399' });
    expect(elementColor('O', 'jmol')).toBe('#00aa00');
    expect(elementColor('C', 'jmol')).toBe('#333399');
    expect(elementColor('O', 'mono')).toBe('#000000');
    setCustomElementColors({});
    expect(elementColor('O', 'jmol')).toBe(defaultElementColor('O'));
  });
});
