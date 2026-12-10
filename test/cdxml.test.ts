import { describe, expect, it } from 'vitest';
import { analyse, smilesToMolecule } from '../src/chem/rdkit';
import { parseCdxml, toCdxml } from '../src/io/cdxml';
import { parseXml, findAll } from '../src/io/xml';
import { addRing } from '../src/editor/sketch';
import { abbreviation } from '../src/model/abbreviations';
import { formula } from '../src/model/chemistry';
import { Molecule, partsOf, type Arrow } from '../src/model/molecule';
import { arrowBeziers } from '../src/render/arrows';
import { bezierAt, curveGeometry } from '../src/render/curves';
import { STYLES } from '../src/render/style';

const style = STYLES[0];

/** Order-independent description of the structure. */
function signature(m: Molecule): string[] {
  const atom = (id: number) => {
    const a = m.atom(id);
    return `${a.isotope ?? ''}${a.abbr ?? a.el}${a.charge || ''}${a.radical ? `r${a.radical}` : ''}`;
  };
  const bonds = [...m.bonds.values()].map((b) => `${atom(b.a)}-${b.order}${b.kind}${b.stereo}-${atom(b.b)}`);
  const haptics = [...m.haptics.values()].map((h) => `${atom(h.metal)}:eta${h.atoms.length}`);
  return [...bonds, ...haptics].sort();
}

/** Shift that moves the first atom of `b` onto the first atom of `a`. */
function offset(a: Molecule, b: Molecule): { x: number; y: number } {
  const p = [...a.atoms.values()][0] ?? { x: [...a.arrows.values()][0].x1, y: [...a.arrows.values()][0].y1 };
  const q = [...b.atoms.values()][0] ?? { x: [...b.arrows.values()][0].x1, y: [...b.arrows.values()][0].y1 };
  return { x: p.x - q.x, y: p.y - q.y };
}

const roundTrip = (m: Molecule, groups?: (l: string) => Molecule | null) => parseCdxml(toCdxml(m, { style, groups }), style);

describe('CDXML', () => {
  it('writes well-formed CDXML with ChemDraw document settings', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('O', 1, 0);
    m.addBond(a.id, b.id, 2);
    const out = toCdxml(m, { style });
    expect(out.startsWith('<?xml')).toBe(true);
    const root = parseXml(out);
    expect(root.name).toBe('CDXML');
    expect(root.attrs.BondLength).toBe('14.4');
    expect(root.attrs.LineWidth).toBe('0.6');
    expect(findAll(root, 'n')).toHaveLength(2);
    const o = findAll(root, 'n').find((n) => n.attrs.Element === '8')!;
    expect(o.attrs.NumHydrogens).toBe('0');
    expect(findAll(o, 's')[0].text).toBe('O');
    expect(findAll(root, 'b')[0].attrs.Order).toBe('2');
  });

  it('keeps atoms, bonds, charges, isotopes, stereo, dative and η bonds', () => {
    const m = new Molecule();
    const fe = m.addAtom('Fe', 3, 0, { charge: 1 });
    const ring = addRing(m, 5, { center: { x: 3, y: -1.6 } });
    m.addHaptic(fe.id, ring.map((a) => a.id));
    const c1 = m.addAtom('C', 0, 0, { isotope: 13 });
    const c2 = m.addAtom('C', 0.87, 0.5);
    const o = m.addAtom('O', -0.87, 0.5);
    const n = m.addAtom('N', 1.8, 0.4, { charge: -1 });
    const c3 = m.addAtom('C', 0, -1, { radical: 1 });
    m.addBond(c1.id, c2.id, 1, { stereo: 'wedge' });
    m.addBond(c1.id, c3.id, 1, { stereo: 'hash' });
    m.addBond(c1.id, o.id, 2);
    m.addBond(c2.id, n.id);
    m.addBond(n.id, fe.id, 1, { kind: 'dative' });
    const h = m.addAtom('O', 4, 2);
    m.addBond(n.id, h.id, 1, { kind: 'dashed' });
    const back = roundTrip(m);
    expect(signature(back)).toEqual(signature(m));
    const d = offset(m, back);
    for (const [i, a] of [...m.atoms.values()].entries()) {
      const b = [...back.atoms.values()][i];
      expect(b.x + d.x).toBeCloseTo(a.x, 2);
      expect(b.y + d.y).toBeCloseTo(a.y, 2);
    }
    expect(formula(back).formula).toBe(formula(m).formula);
  });

  it('keeps wedges pointing the same way, so R/S stays', async () => {
    const ala = (await smilesToMolecule('C[C@@H](C(=O)O)N'))!;
    const back = roundTrip(ala);
    expect([...(await analyse(back))!.atomCip.values()]).toEqual(['S']);
  });

  it('writes group labels as fragment nodes with the group inside, and reads them back as labels', async () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const g = m.addAtom('O', 1, 0, { abbr: 'OMe' });
    const e = m.addAtom('C', -1, 0, { abbr: 'CO2Et' });
    m.addBond(c.id, g.id);
    m.addBond(c.id, e.id);
    const mols = new Map<string, Molecule>();
    for (const l of ['OMe', 'CO2Et']) mols.set(l, (await smilesToMolecule(abbreviation(l)!.smiles))!);
    const out = toCdxml(m, { style, groups: (l) => mols.get(l) ?? null });
    const root = parseXml(out);
    const frag = findAll(root, 'n').filter((n) => n.attrs.NodeType === 'Fragment');
    expect(frag).toHaveLength(2);
    // Inner fragment: the group's atoms and a connection point.
    expect(findAll(frag[0], 'n').some((n) => n.attrs.NodeType === 'ExternalConnectionPoint')).toBe(true);
    const back = parseCdxml(out);
    expect(signature(back)).toEqual(signature(m));
    expect(formula(back).formula).toBe(formula(m).formula);
  });

  it('keeps generic groups and free labels', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const r = m.addAtom('R', 1, 0);
    const ar = m.addAtom('Ar', -1, 0);
    m.addBond(c.id, r.id);
    m.addBond(c.id, ar.id);
    const back = roundTrip(m);
    expect([...back.atoms.values()].map((a) => a.el).sort()).toEqual(['Ar', 'C', 'R']);
  });

  it('keeps double bond positions and colours', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0, {});
    const b = m.addAtom('C', 1, 0);
    const n = m.addAtom('N', 2, 0.5, { color: '#cc0000' });
    m.addBond(a.id, b.id, 2, { position: 1, color: '#0055ff' });
    m.addBond(b.id, n.id, 2, { position: 0 });
    const back = roundTrip(m);
    const bonds = [...back.bonds.values()];
    expect(bonds.map((x) => x.position)).toEqual([1, 0]);
    expect(bonds[0].color).toBe('#0055ff');
    expect([...back.atoms.values()][2].color).toBe('#cc0000');
  });

  it('keeps straight scheme arrows of every kind with their conditions', () => {
    const m = new Molecule();
    const kinds: Arrow['kind'][] = ['forward', 'equilibrium', 'resonance', 'retro', 'failed', 'blocked', 'dashed'];
    kinds.forEach((k, i) => m.addArrow(k, 0, i * 2, 3, i * 2, { above: 'H_2O, \\Delta', below: 'THF\n2 h', color: i === 1 ? '#00aa00' : undefined }));
    const back = roundTrip(m);
    const arrows = [...back.arrows.values()];
    expect(arrows.map((a) => a.kind)).toEqual(kinds);
    const d = offset(m, back);
    for (const [i, a] of arrows.entries()) {
      expect(a.x1 + d.x).toBeCloseTo(0, 2);
      expect(a.x2 + d.x).toBeCloseTo(3, 2);
      expect(a.y1 + d.y).toBeCloseTo(i * 2, 2);
      expect(a.above).toBe('H_2O, Δ');
      expect(a.below).toBe('THF\n2 h');
    }
    expect(arrows[1].color).toBe('#00aa00');
    expect(back.texts.size).toBe(0);
  });

  it('writes an arc arrow as a ChemDraw arc and reads the same arc back', () => {
    const m = new Molecule();
    m.addArrow('forward', 0, 0, 2, 0, { via: [{ x: 1, y: -0.6 }] });
    const out = toCdxml(m, { style });
    const arrow = findAll(parseXml(out), 'arrow')[0];
    expect(arrow.attrs.AngularSize).toBeDefined();
    const back = parseCdxml(out);
    const a = [...back.arrows.values()][0];
    const d = offset(m, back);
    expect(a.via).toHaveLength(1);
    expect(a.via![0].x + d.x).toBeCloseTo(1, 2);
    expect(a.via![0].y + d.y).toBeCloseTo(-0.6, 2);
  });

  it('writes a free Bézier arrow as a curve and keeps its shape', () => {
    const m = new Molecule();
    const src = m.addArrow('equilibrium', 0, 0, 4, 0, { via: [{ x: 1, y: -1, hx: 0.5, hy: 0 }, { x: 3, y: 1 }], t1: { x: 0.2, y: -0.4 } });
    const back = roundTrip(m);
    const a = [...back.arrows.values()][0];
    expect(partsOf(a)).toEqual(partsOf(src));
    const d = offset(m, back);
    const p = arrowBeziers(src);
    const q = arrowBeziers(a);
    for (const t of [0.1, 0.5, 0.9]) {
      for (let i = 0; i < p.length; i++) {
        const u = bezierAt(p[i], t);
        const v = bezierAt(q[i], t);
        expect(v.x + d.x).toBeCloseTo(u.x, 2);
        expect(v.y + d.y).toBeCloseTo(u.y, 2);
      }
    }
  });

  it('keeps curved electron arrows anchored to their atoms and bonds', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const o = m.addAtom('O', 1, 0);
    const n = m.addAtom('N', -1.5, 0.8, { charge: -1 });
    const co = m.addBond(c.id, o.id, 2);
    m.addCurve('pair', { atom: n.id }, { atom: c.id }, { bend: 0.4 });
    m.addCurve('single', { bond: co.id }, { atom: o.id }, { bend: -0.5, color: '#ff0000' });
    const back = roundTrip(m);
    const curves = [...back.curves.values()];
    expect(curves.map((x) => x.kind)).toEqual(['pair', 'single']);
    expect(curves[0].from).toEqual({ atom: [...back.atoms.values()][2].id });
    expect(curves[0].to).toEqual({ atom: [...back.atoms.values()][0].id });
    expect(curves[1].from).toEqual({ bond: [...back.bonds.values()][0].id });
    expect(curves[1].color).toBe('#ff0000');
    // The same bow to the same side.
    const g0 = curveGeometry(m, [...m.curves.values()][0], style)!;
    const g1 = curveGeometry(back, curves[0], style)!;
    expect(g1.side).toBe(g0.side);
    expect(curves[0].bend!).toBeCloseTo(0.4, 1);
  });

  it('keeps shapes, brackets, texts, compound numbers and ring fills', () => {
    const m = new Molecule();
    const ring = addRing(m, 6, { center: { x: 0, y: 0 } });
    m.setRingFill(ring.map((a) => a.id), '#ffcc00');
    m.ringFillOf(ring.map((a) => a.id))!.scale = 0.6;
    m.addShape('rect', -2, -2, 2, 2, { dashed: true, color: '#3366ff', radius: 0.3 });
    m.addShape('ellipse', 3, -1, 5, 1, { fill: '#eeeeee', bold: true });
    m.addShape('line', 6, 0, 8, 1);
    m.addBracket('square', -1.5, -1.5, 1.5, 1.5, { sup: '2+' });
    m.addText(0, 4, 'yield 85 %, *cis*\nCH_2Cl_2');
    const num = m.addText(0, 2.2, '3a');
    num.kind = 'number';
    num.anchor = ring[0].id;
    const back = roundTrip(m);
    const shapes = [...back.shapes.values()];
    expect(shapes.map((s) => s.kind)).toEqual(['rect', 'ellipse', 'line']);
    expect(shapes[0]).toMatchObject({ dashed: true, color: '#3366ff' });
    expect(shapes[0].radius).toBeCloseTo(0.3, 2);
    expect(shapes[1]).toMatchObject({ fill: '#eeeeee', bold: true });
    const fills = [...back.ringFills.values()];
    expect(fills).toHaveLength(1);
    expect(fills[0].color).toBe('#ffcc00');
    expect(fills[0].scale).toBeCloseTo(0.6, 2);
    const br = [...back.brackets.values()][0];
    expect(br.kind).toBe('square');
    expect(br.sup).toBe('2+');
    const texts = [...back.texts.values()];
    expect(texts.find((t) => !t.kind)!.text).toBe('yield 85 %, *cis*\nCH_2Cl_2');
    const n = texts.find((t) => t.kind === 'number')!;
    expect(n.text).toBe('3a');
    expect(n.anchor).toBeDefined();
  });

  it('reads ChemDraw files with any bond length and formula labels', () => {
    const src = `<?xml version="1.0" encoding="UTF-8" ?>
<!DOCTYPE CDXML SYSTEM "http://www.cambridgesoft.com/xml/cdxml.dtd" >
<CDXML BondLength="30" LabelSize="10">
<colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/><color r="1" g="0" b="0"/></colortable>
<fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable>
<page id="1">
<fragment id="2">
<n id="3" p="100 100"/>
<n id="4" p="130 100" Element="7" NumHydrogens="2"><t p="127 104"><s font="3" size="10" face="96">NH2</s></t></n>
<n id="5" p="85 74.02" color="4" NodeType="Nickname"><t p="80 78"><s font="3" size="10" face="96">Ph</s></t></n>
<b id="6" B="3" E="4"/>
<b id="7" B="3" E="5" Display="WedgeEnd"/>
</fragment>
<arrow id="8" Head3D="250 100 0" Tail3D="180 100 0" ArrowheadHead="Full" ArrowheadType="Solid"/>
<t id="9" p="200 150"><s font="3" size="10" face="0">Text </s><s font="3" size="10" face="2">in italics</s></t>
</page>
</CDXML>`;
    const m = parseCdxml(src);
    const atoms = [...m.atoms.values()];
    expect(atoms.map((a) => a.abbr ?? a.el)).toEqual(['C', 'N', 'Ph']);
    // 30 pt bonds become one bond length.
    expect(atoms[1].x - atoms[0].x).toBeCloseTo(1, 3);
    // WedgeEnd: the narrow end at the end atom.
    const wedge = [...m.bonds.values()].find((b) => b.stereo === 'wedge')!;
    expect(m.atom(wedge.a).abbr).toBe('Ph');
    expect([...m.arrows.values()][0].kind).toBe('forward');
    expect([...m.texts.values()][0].text).toBe('Text *in italics*');
  });
});
