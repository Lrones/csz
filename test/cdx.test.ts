import { describe, expect, it } from 'vitest';
import { cdxFromTree, cdxToTree, isCdx, parseCdx, toCdx } from '../src/io/cdx';
import { parseCdxml, toCdxml, toCdxmlTree } from '../src/io/cdxml';
import { parseXml, type XmlElement } from '../src/io/xml';
import { serializeCsz } from '../src/io/csz';
import { addRing } from '../src/editor/sketch';
import { Molecule } from '../src/model/molecule';
import { STYLES } from '../src/render/style';
import chemdrawTest from './fixtures/chemdraw-test.cdxml?raw';
import realCdxml from './fixtures/ring-stereo1.cdxml?raw';
import realCdxBase64 from './fixtures/ring-stereo1.cdx.b64?raw';

const style = STYLES[0];

/** Attribute values equal as numbers (CDX rounds to 1/65536 pt) or as text. */
function sameValue(a: string, b: string, tol = 0.01): boolean {
  if (a === b) return true;
  const x = a.trim().split(/\s+/);
  const y = b.trim().split(/\s+/);
  if (x.length !== y.length) return new Set(x).size === new Set(y).size && x.every((t) => y.includes(t));
  return x.every((v, i) => Math.abs(Number(v) - Number(y[i])) <= tol || v === y[i]);
}

/** CDX stores these as integers or tenths. */
const TOLERANCE: Record<string, number> = { AngularSize: 0.05, CornerRadius: 0.5 };
/** Text-run defaults that CDX always stores and the reader leaves out (as ChemDraw does). */
const DEFAULTS: Record<string, string> = { face: '0', color: '3' };

/** Differences between two element trees. */
function diff(a: XmlElement, b: XmlElement, path = a.name, out: string[] = []): string[] {
  if (a.name !== b.name) out.push(`${path}: <${b.name}> instead of <${a.name}>`);
  for (const [k, v] of Object.entries(a.attrs)) {
    const w = b.attrs[k] ?? (a.name === 's' ? DEFAULTS[k] : undefined);
    if (w === undefined) out.push(`${path}@${k} missing`);
    else if (!sameValue(v, w, TOLERANCE[k])) out.push(`${path}@${k}: ${w} instead of ${v}`);
  }
  if (a.text.trim() !== b.text.trim() || (a.name === 's' && a.text !== b.text)) out.push(`${path}: text "${b.text}" instead of "${a.text}"`);
  if (a.children.length !== b.children.length) out.push(`${path}: ${b.children.length} children instead of ${a.children.length}`);
  a.children.forEach((c, i) => b.children[i] && diff(c, b.children[i], `${path}/${c.name}[${i}]`, out));
  return out;
}

function sample(): Molecule {
  const m = new Molecule();
  const fe = m.addAtom('Fe', 3, 0, { charge: 1 });
  const ring = addRing(m, 5, { center: { x: 3, y: -1.6 } });
  m.addHaptic(fe.id, ring.map((a) => a.id));
  const c1 = m.addAtom('C', 0, 0, { isotope: 13 });
  const c2 = m.addAtom('C', 0.87, 0.5);
  const o = m.addAtom('O', 1.74, 0, { charge: -1, color: '#cc0000' });
  m.addBond(c1.id, c2.id, 1, { stereo: 'wedge' });
  m.addBond(c2.id, o.id, 2);
  m.addBond(o.id, fe.id, 1, { kind: 'dative' });
  m.addAtom('N', 5, 1, { radical: 1 });
  m.addArrow('forward', 0, 3, 4, 3, { above: 'H₂O, 25 °C', below: 'μW' });
  m.addShape('roundrect', 6, 0, 8, 1.5, { dashed: true, color: '#0055aa' });
  m.addText(0, 5, 'Note: δ 7.26 ppm');
  return m;
}

describe('CDX (binary ChemDraw)', () => {
  it('writes the CDX header and a document object', () => {
    const b = toCdx(sample(), { style });
    expect(isCdx(b)).toBe(true);
    expect(String.fromCharCode(...b.subarray(0, 8))).toBe('VjCD0100');
    expect([...b.subarray(8, 12)]).toEqual([4, 3, 2, 1]);
    expect([...b.subarray(12, 22)]).toEqual(new Array(10).fill(0));
    // Document object tag 0x8000, little-endian.
    expect([b[22], b[23]]).toEqual([0x00, 0x80]);
    // Ends with the document's end-of-object tag.
    expect([b[b.length - 2], b[b.length - 1]]).toEqual([0, 0]);
  });

  it('holds the same object tree as CDXML (sample drawing)', () => {
    const tree = toCdxmlTree(sample(), { style, program: 'CSZ test' });
    expect(diff(tree, cdxToTree(cdxFromTree(tree)))).toEqual([]);
  });

  it('holds the same object tree as CDXML (ChemDraw test document with every object kind)', () => {
    const tree = parseXml(chemdrawTest);
    expect(diff(tree, cdxToTree(cdxFromTree(tree)))).toEqual([]);
  });

  it('reads back the same drawing as CDXML', () => {
    const m = sample();
    const viaXml = parseCdxml(toCdxml(m, { style }), style);
    const viaCdx = parseCdx(toCdx(m, { style }), style);
    const plain = (x: Molecule) => JSON.parse(serializeCsz(x));
    expect(plain(viaCdx)).toEqual(plain(viaXml));
    expect(viaCdx.atoms.size).toBe(m.atoms.size);
    expect([...viaCdx.arrows.values()][0].above).toBe('H₂O, 25 °C');
    expect([...viaCdx.texts.values()].some((t) => t.text.includes('δ 7.26'))).toBe(true);
    // Corner radius (percent of the line width in CDX) comes back as drawn.
    const r = (x: Molecule) => [...x.shapes.values()][0].radius ?? 0;
    expect(r(viaCdx)).toBeCloseTo(Math.min(2, 1.5, 1.2) * 0.25, 1);
  });

  it('encodes coordinates, points and rectangles as the CDX specification says', () => {
    const tree: XmlElement = {
      name: 'CDXML',
      attrs: { BondLength: '14.4' },
      children: [{ name: 'page', attrs: { id: '1', BoundingBox: '1 2 3 4' }, children: [{ name: 'fragment', attrs: { id: '2' }, children: [{ name: 'n', attrs: { id: '3', p: '10 20', Element: '8' }, children: [], text: '' }], text: '' }], text: '' }],
      text: '',
    };
    const b = cdxFromTree(tree);
    const v = new DataView(b.buffer);
    // Document: tag, id, then BondLength (0x0805, 4 bytes, 14.4 × 65536).
    expect(v.getUint16(28, true)).toBe(0x0805);
    expect(v.getUint16(30, true)).toBe(4);
    expect(v.getInt32(32, true)).toBe(Math.round(14.4 * 65536));
    // Page: BoundingBox as top, left, bottom, right.
    expect(v.getUint16(36, true)).toBe(0x8001);
    expect(v.getUint16(42, true)).toBe(0x0204);
    expect([0, 1, 2, 3].map((i) => v.getInt32(46 + i * 4, true) / 65536)).toEqual([2, 1, 4, 3]);
    // Node position: y before x.
    let n = 62;
    while (v.getUint16(n, true) !== 0x8004) n++;
    expect(v.getUint32(n + 2, true)).toBe(3);
    expect(v.getUint16(n + 6, true)).toBe(0x0200);
    expect(v.getUint16(n + 8, true)).toBe(8);
    expect([v.getInt32(n + 10, true), v.getInt32(n + 14, true)].map((x) => x / 65536)).toEqual([20, 10]);
  });

  it('skips objects and properties it does not know', () => {
    const tree = toCdxmlTree(sample(), { style });
    const b = cdxFromTree(tree);
    // Insert an unknown property (0x7ff0, 3 bytes) and an unknown empty object (0x80ff) after the document id.
    const extra = Uint8Array.from([0xf0, 0x7f, 3, 0, 1, 2, 3, 0xff, 0x80, 9, 0, 0, 0, 0, 0]);
    const patched = new Uint8Array(b.length + extra.length);
    patched.set(b.subarray(0, 28));
    patched.set(extra, 28);
    patched.set(b.subarray(28), 28 + extra.length);
    const m = parseCdx(patched, style);
    expect(m.atoms.size).toBe(sample().atoms.size);
  });

  it('rejects files that are not CDX', () => {
    expect(() => parseCdx(new TextEncoder().encode('<?xml version="1.0"?><CDXML/>'))).toThrow(/CDX/);
    expect(() => parseCdx(toCdx(sample(), { style }).subarray(0, 60))).toThrow(/truncated/);
  });
});

// ring-stereo1.cdx/.cdxml: the same drawing saved by ChemDraw 21 in both forms (RDKit test data, BSD-3-Clause).
describe('CDX written by ChemDraw', () => {
  it('reads the same drawing from ChemDraw CDX as from ChemDraw CDXML', () => {
    const bytes = Uint8Array.from(atob(realCdxBase64.replace(/\s+/g, '')), (c) => c.charCodeAt(0));
    expect(isCdx(bytes)).toBe(true);
    const a = parseCdxml(realCdxml, style);
    const b = parseCdx(bytes, style);
    expect(b.atoms.size).toBeGreaterThan(0);
    expect(JSON.parse(serializeCsz(b))).toEqual(JSON.parse(serializeCsz(a)));
  });
});
