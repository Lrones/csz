import { parseCdxmlTree, toCdxmlTree, type CdxmlOptions } from './cdxml';
import type { DrawingStyle } from '../render/style';
import type { Molecule } from '../model/molecule';
import type { XmlElement } from './xml';

/**
 * ChemDraw binary format (CDX). CDX and CDXML hold the same object tree: every CDXML element
 * is a CDX object (tag ≥ 0x8000 and a 32-bit id) and every attribute a property (16-bit tag,
 * 16-bit length, little-endian data). So CDX is written from and read into the same element
 * tree as CDXML (toCdxmlTree / parseCdxmlTree), and this module only translates between the
 * two encodings for the objects and properties CSZ writes and reads.
 *
 * Tags, data types and units follow the CDX format specification and the Revvity open-source
 * ChemDraw library (BSD-3-Clause, github.com/Glysade/chemdraw, CDXConstants.h and the object
 * classes). Units that differ between the two forms: coordinates are pt in CDXML and pt·65536
 * (INT32) in CDX; points are "x y" in CDXML but y before x in CDX; rectangles are
 * "left top right bottom" in CDXML but top, left, bottom, right in CDX; font sizes are pt in
 * CDXML and 1/20 pt in CDX; arc angles are degrees in CDXML and 1/10 degree in CDX.
 *
 * Reading skips objects and properties it does not know (as ChemDraw does), so files from
 * ChemDraw open with whatever CSZ understands of them.
 */

export const CDX_HEADER = 'VjCD0100';

type Kind =
  | 'int' // plain integer
  | 'enum' // one name of a table
  | 'flags' // space-separated names, OR-ed bits
  | 'coord' // pt → INT32 pt·65536
  | 'pt2' // "x y" → y, x (INT32 each)
  | 'pt3' // "x y z" → x, y, z
  | 'rect' // "l t r b" → t, l, b, r
  | 'str' // CDXString without styles
  | 'id' // UINT32
  | 'ids' // UINT32 list
  | 'countedIds' // UINT16 count, UINT32 list
  | 'curve' // UINT16 count, points (y, x)
  | 'implied' // present = yes, no data
  | 'tenths' // degrees → INT16 tenths
  | 'angle' // degrees → INT32 degrees·65536
  | 'spacing' // percent → INT16 tenths of a percent
  | 'lineHeight' // pt or "auto" → INT16 1/20 pt (1 = automatic)
  | 'charge'; // INT8 (or INT32 ·2^24 when fractional)

interface Prop {
  tag: number;
  kind: Kind;
  /** Byte size of integer data. */
  size?: 1 | 2 | 4;
  signed?: boolean;
  table?: Record<string, number>;
}

const NODE_TYPE = {
  Unspecified: 0, Element: 1, ElementList: 2, ElementListNickname: 3, Nickname: 4, Fragment: 5, Formula: 6,
  GenericNickname: 7, AnonymousAlternativeGroup: 8, NamedAlternativeGroup: 9, MultiAttachment: 10,
  VariableAttachment: 11, ExternalConnectionPoint: 12, LinkNode: 13, Monomer: 14,
};
const BOND_ORDER = {
  '1': 0x1, '2': 0x2, '3': 0x4, '4': 0x8, '5': 0x10, '6': 0x20, '0.5': 0x40, '1.5': 0x80, '2.5': 0x100,
  '3.5': 0x200, '4.5': 0x400, '5.5': 0x800, dative: 0x1000, ionic: 0x2000, hydrogen: 0x4000, threecenter: 0x8000,
};
const BOND_DISPLAY = {
  Solid: 0, Dash: 1, Hash: 2, WedgedHashBegin: 3, WedgedHashEnd: 4, Bold: 5, WedgeBegin: 6, WedgeEnd: 7, Wavy: 8,
  HollowWedgeBegin: 9, HollowWedgeEnd: 10, WavyWedgeBegin: 11, WavyWedgeEnd: 12, Dot: 13, DashDot: 14, DottedHydrogen: 19,
};
/** Written as positions the user set (0x01xx), so ChemDraw keeps them. */
const DOUBLE_POSITION = { Center: 0x100, Right: 0x101, Left: 0x102 };
const HEAD_TYPE = { Unspecified: 0, Solid: 1, Hollow: 2, Angle: 3 };
const HEAD_POSITION = { Unspecified: 0, None: 1, Full: 2, HalfLeft: 3, HalfRight: 4 };
const NO_GO = { Unspecified: 0, None: 1, Cross: 2, Hash: 3 };
const FILL_TYPE = { Unspecified: 0, None: 1, Solid: 2, Shaded: 4, Gradient: 8, Pattern: 16 };
const LINE_TYPE = { Solid: 0, Dashed: 1, Bold: 2, Wavy: 4 };
const GRAPHIC_TYPE = { Undefined: 0, Line: 1, Arc: 2, Rectangle: 3, Oval: 4, Orbital: 5, Bracket: 6, Symbol: 7 };
const BRACKET_TYPE = { RoundPair: 0, SquarePair: 1, CurlyPair: 2, Square: 3, Curly: 4, Round: 5 };
const RECT_TYPE = { Plain: 0, RoundEdge: 1, Shadow: 2, Shaded: 4, Filled: 8, Dashed: 16, Bold: 32 };
const OVAL_TYPE = { Plain: 0, Circle: 1, Shaded: 2, Filled: 4, Dashed: 8, Bold: 16, Shadowed: 32 };
const ARROW_TYPE = { NoHead: 0, HalfHead: 1, FullHead: 2, Resonance: 4, Equilibrium: 8, Hollow: 16, RetroSynthetic: 32 };
const JUSTIFICATION = { Right: -1, Left: 0, Center: 1, Full: 2, Above: 3, Below: 4, Auto: 5, Best: 6 };
const LABEL_DISPLAY = { Auto: 0, Left: 1, Center: 2, Right: 3, Above: 4, Below: 5, Best: 6 };
const RADICAL = { None: 0, Singlet: 1, Doublet: 2, Triplet: 3 };

const P = (tag: number, kind: Kind, size?: 1 | 2 | 4, table?: Record<string, number>, signed = false): Prop => ({ tag, kind, size, table, signed });

/** The CDXML attributes CSZ writes or reads, with their CDX property. */
const PROPS: Record<string, Prop> = {
  CreationProgram: P(0x0003, 'str'),
  Z: P(0x000a, 'int', 2, undefined, true),
  SupersededBy: P(0x0012, 'id'),
  p: P(0x0200, 'pt2'),
  BoundingBox: P(0x0204, 'rect'),
  Head3D: P(0x0207, 'pt3'),
  Tail3D: P(0x0208, 'pt3'),
  Center3D: P(0x020d, 'pt3'),
  MajorAxisEnd3D: P(0x020e, 'pt3'),
  MinorAxisEnd3D: P(0x020f, 'pt3'),
  color: P(0x0301, 'int', 2),
  bgcolor: P(0x0302, 'int', 2),
  NodeType: P(0x0400, 'enum', 2, NODE_TYPE),
  Element: P(0x0402, 'int', 2),
  Isotope: P(0x0420, 'int', 2, undefined, true),
  Charge: P(0x0421, 'charge'),
  Radical: P(0x0422, 'enum', 1, RADICAL),
  NumHydrogens: P(0x042b, 'int', 2),
  Attachments: P(0x0432, 'countedIds'),
  GenericNickname: P(0x0433, 'str'),
  Order: P(0x0600, 'flags', 2, BOND_ORDER),
  Display: P(0x0601, 'enum', 2, BOND_DISPLAY),
  Display2: P(0x0602, 'enum', 2, BOND_DISPLAY),
  DoublePosition: P(0x0603, 'enum', 2, DOUBLE_POSITION),
  B: P(0x0604, 'id'),
  E: P(0x0605, 'id'),
  Justification: P(0x0701, 'enum', 1, JUSTIFICATION, true),
  LineHeight: P(0x0702, 'lineHeight'),
  LabelAlignment: P(0x0705, 'enum', 1, LABEL_DISPLAY),
  ChainAngle: P(0x0803, 'angle'),
  BondSpacing: P(0x0804, 'spacing'),
  BondLength: P(0x0805, 'coord'),
  BoldWidth: P(0x0806, 'coord'),
  LineWidth: P(0x0807, 'coord'),
  MarginWidth: P(0x0808, 'coord'),
  HashSpacing: P(0x0809, 'coord'),
  WidthPages: P(0x080f, 'int', 2, undefined, true),
  HeightPages: P(0x0810, 'int', 2, undefined, true),
  HeaderPosition: P(0x0816, 'coord'),
  FooterPosition: P(0x0818, 'coord'),
  PrintTrimMarks: P(0x0819, 'implied'),
  LabelJustification: P(0x0823, 'enum', 1, JUSTIFICATION, true),
  GraphicType: P(0x0a00, 'enum', 2, GRAPHIC_TYPE),
  LineType: P(0x0a01, 'flags', 2, LINE_TYPE),
  ArrowType: P(0x0a02, 'flags', 2, ARROW_TYPE),
  RectangleType: P(0x0a03, 'flags', 2, RECT_TYPE),
  OvalType: P(0x0a04, 'flags', 2, OVAL_TYPE),
  BracketType: P(0x0a06, 'enum', 2, BRACKET_TYPE),
  HeadSize: P(0x0a20, 'int', 2, undefined, true),
  AngularSize: P(0x0a21, 'tenths'),
  CurvePoints: P(0x0a23, 'curve'),
  ArrowheadType: P(0x0a2f, 'enum', 2, HEAD_TYPE),
  ArrowheadCenterSize: P(0x0a30, 'int', 2),
  ArrowheadWidth: P(0x0a31, 'int', 2),
  ArrowShaftSpacing: P(0x0a33, 'int', 2),
  ArrowheadHead: P(0x0a35, 'enum', 2, HEAD_POSITION),
  ArrowheadTail: P(0x0a36, 'enum', 2, HEAD_POSITION),
  FillType: P(0x0a37, 'flags', 2, FILL_TYPE),
  Closed: P(0x0a39, 'implied'),
  NoGo: P(0x0a3b, 'enum', 1, NO_GO),
  CornerRadius: P(0x0a3c, 'int', 2, undefined, true),
  ReactionStepArrows: P(0x0c04, 'ids'),
  ReactionStepObjectsAboveArrow: P(0x0c05, 'ids'),
  ReactionStepObjectsBelowArrow: P(0x0c06, 'ids'),
};

/** Document properties that are written as one combined property in CDX. */
const TAG_FONT_TABLE = 0x0100;
const TAG_COLOR_TABLE = 0x0300;
const TAG_TEXT = 0x0700;
const TAG_UTF8_TEXT = 0x0709;
const TAG_LABEL_STYLE = 0x080a;
const TAG_CAPTION_STYLE = 0x080b;
/** Split forms of the label and caption styles (as in CDXML). */
const STYLE_PARTS: Record<number, [string, string, string]> = {
  [TAG_LABEL_STYLE]: ['LabelFont', 'LabelFace', 'LabelSize'],
  [TAG_CAPTION_STYLE]: ['CaptionFont', 'CaptionFace', 'CaptionSize'],
};
const SPLIT_STYLE = new Map<number, [string, 'font' | 'face' | 'size']>([
  [0x081a, ['LabelFont', 'font']],
  [0x081c, ['LabelSize', 'size']],
  [0x081e, ['LabelFace', 'face']],
  [0x081b, ['CaptionFont', 'font']],
  [0x081d, ['CaptionSize', 'size']],
  [0x081f, ['CaptionFace', 'face']],
]);

const OBJECTS: Record<string, number> = {
  CDXML: 0x8000,
  page: 0x8001,
  group: 0x8002,
  fragment: 0x8003,
  n: 0x8004,
  b: 0x8005,
  t: 0x8006,
  graphic: 0x8007,
  curve: 0x8008,
  scheme: 0x800d,
  step: 0x800e,
  arrow: 0x8021,
};
const OBJECT_NAMES = new Map(Object.entries(OBJECTS).map(([k, v]) => [v, k]));
const PROP_BY_TAG = new Map(Object.entries(PROPS).map(([k, v]) => [v.tag, [k, v] as const]));

// ------------------------------------------------------------------------------------ text encoding

/** Windows-1252 code points 0x80–0x9F (the rest of 0x00–0xFF is Latin-1). */
const CP1252_HIGH = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
];

function encode1252(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) out.push(c);
    else {
      const i = CP1252_HIGH.indexOf(c);
      out.push(i >= 0 ? 0x80 + i : 0x3f);
    }
  }
  return Uint8Array.from(out);
}

function decode1252(b: Uint8Array): string {
  let s = '';
  for (const c of b) s += String.fromCharCode(c >= 0x80 && c < 0xa0 ? CP1252_HIGH[c - 0x80] : c);
  return s;
}

const utf8 = new TextEncoder();
const utf8d = new TextDecoder('utf-8');

// ------------------------------------------------------------------------------------ writer

class Sink {
  private buf = new Uint8Array(4096);
  private view = new DataView(this.buf.buffer);
  len = 0;
  private room(n: number): void {
    if (this.len + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.len + n) size *= 2;
    const b = new Uint8Array(size);
    b.set(this.buf.subarray(0, this.len));
    this.buf = b;
    this.view = new DataView(b.buffer);
  }
  u8(v: number): void {
    this.room(1);
    this.view.setUint8(this.len++, v & 0xff);
  }
  u16(v: number): void {
    this.room(2);
    this.view.setUint16(this.len, v & 0xffff, true);
    this.len += 2;
  }
  i32(v: number): void {
    this.room(4);
    this.view.setInt32(this.len, v | 0, true);
    this.len += 4;
  }
  u32(v: number): void {
    this.room(4);
    this.view.setUint32(this.len, v >>> 0, true);
    this.len += 4;
  }
  bytes(b: Uint8Array): void {
    this.room(b.length);
    this.buf.set(b, this.len);
    this.len += b.length;
  }
  result(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

/** A property's data, built separately so its length is known. */
function data(fill: (s: Sink) => void): Uint8Array {
  const s = new Sink();
  fill(s);
  return s.result();
}

function putProp(s: Sink, tag: number, d: Uint8Array): void {
  s.u16(tag);
  if (d.length >= 0xffff) {
    s.u16(0xffff);
    s.u32(d.length);
  } else s.u16(d.length);
  s.bytes(d);
}

const coord = (v: number) => Math.round(v * 65536);
const numList = (v: string) => v.trim().split(/[\s,]+/).filter(Boolean).map(Number);

function putInt(s: Sink, v: number, size: 1 | 2 | 4): void {
  if (size === 1) s.u8(v);
  else if (size === 2) s.u16(v);
  else s.i32(v);
}

function lookup(table: Record<string, number>, name: string, attr: string): number {
  const v = table[name];
  if (v === undefined) throw new Error(`CDX: unknown ${attr} value "${name}"`);
  return v;
}

/** CDX data of a CDXML attribute value, or null when the attribute has no CDX form here. */
function encodeProp(name: string, value: string): { tag: number; d: Uint8Array } | null {
  const p = PROPS[name];
  if (!p) return null;
  const d = data((s) => {
    switch (p.kind) {
      case 'int':
        putInt(s, Math.round(Number(value)), p.size ?? 2);
        break;
      case 'enum':
        putInt(s, lookup(p.table!, value, name), p.size ?? 2);
        break;
      case 'flags': {
        let v = 0;
        for (const t of value.trim().split(/\s+/).filter(Boolean)) v |= lookup(p.table!, t, name);
        putInt(s, v, p.size ?? 2);
        break;
      }
      case 'coord':
        s.i32(coord(Number(value)));
        break;
      case 'pt2': {
        const [x, y] = numList(value);
        s.i32(coord(y));
        s.i32(coord(x));
        break;
      }
      case 'pt3': {
        const [x, y, z] = numList(value);
        s.i32(coord(x));
        s.i32(coord(y));
        s.i32(coord(z ?? 0));
        break;
      }
      case 'rect': {
        const [l, t, r, b] = numList(value);
        for (const v of [t, l, b, r]) s.i32(coord(v));
        break;
      }
      case 'str':
        s.u16(0);
        s.bytes(encode1252(value));
        break;
      case 'id':
        s.u32(Number(value));
        break;
      case 'ids':
        for (const v of numList(value)) s.u32(v);
        break;
      case 'countedIds': {
        const ids = numList(value);
        s.u16(ids.length);
        for (const v of ids) s.u32(v);
        break;
      }
      case 'curve': {
        const v = numList(value);
        s.u16(v.length >> 1);
        for (let i = 0; i + 1 < v.length; i += 2) {
          s.i32(coord(v[i + 1]));
          s.i32(coord(v[i]));
        }
        break;
      }
      case 'implied':
        break;
      case 'tenths':
        s.u16(Math.round(Number(value) * 10));
        break;
      case 'angle':
        s.i32(Math.round(Number(value) * 65536));
        break;
      case 'spacing':
        s.u16(Math.round(Number(value) * 10));
        break;
      case 'lineHeight':
        s.u16(value === 'auto' ? 1 : Math.round(Number(value) * 20));
        break;
      case 'charge': {
        const c = Number(value);
        if (Number.isInteger(c)) s.u8(c);
        else s.i32(Math.round(c * 0x1000000));
        break;
      }
    }
  });
  if (p.kind === 'implied' && value !== 'yes') return null;
  return { tag: p.tag, d };
}

interface Run {
  start: number;
  font: number;
  face: number;
  size: number;
  color: number;
}

/** A CDXString: style runs (start, font, face, size in 1/20 pt, colour) and the text bytes. */
function cdxString(runs: Run[], bytes: Uint8Array): Uint8Array {
  return data((s) => {
    s.u16(runs.length);
    for (const r of runs) {
      s.u16(r.start);
      s.u16(r.font);
      s.u16(r.face);
      s.u16(r.size);
      s.u16(r.color);
    }
    s.bytes(bytes);
  });
}

/** The text of a <t> element: legacy text (Windows-1252) and the same as UTF-8, as ChemDraw writes both. */
function textProps(s: Sink, t: XmlElement): void {
  const parts = t.children.filter((c) => c.name === 's');
  if (!parts.length) return;
  const legacy: Run[] = [];
  const modern: Run[] = [];
  const lb: Uint8Array[] = [];
  const ub: Uint8Array[] = [];
  let [li, ui] = [0, 0];
  for (const p of parts) {
    const style = {
      font: Number(p.attrs.font ?? 0xffff) & 0xffff,
      face: Number(p.attrs.face ?? 0),
      size: Math.round(Number(p.attrs.size ?? 10) * 20),
      color: Number(p.attrs.color ?? 3),
    };
    const a = encode1252(p.text);
    const b = utf8.encode(p.text);
    legacy.push({ start: li, ...style });
    modern.push({ start: ui, ...style });
    lb.push(a);
    ub.push(b);
    li += a.length;
    ui += b.length;
  }
  const join = (list: Uint8Array[]) => data((x) => list.forEach((b) => x.bytes(b)));
  putProp(s, TAG_TEXT, cdxString(legacy, join(lb)));
  putProp(s, TAG_UTF8_TEXT, cdxString(modern, join(ub)));
}

function fontTable(el: XmlElement): Uint8Array {
  const fonts = el.children.filter((c) => c.name === 'font');
  return data((s) => {
    s.u16(0); // platform (Windows); no longer used
    s.u16(fonts.length);
    for (const f of fonts) {
      const name = encode1252(f.attrs.name ?? 'Arial');
      s.u16(Number(f.attrs.id ?? 0));
      s.u16(f.attrs.charset === 'utf-8' ? 65001 : 1252);
      s.u16(name.length);
      s.bytes(name);
    }
  });
}

function colorTable(el: XmlElement): Uint8Array {
  const colors = el.children.filter((c) => c.name === 'color');
  return data((s) => {
    s.u16(colors.length);
    for (const c of colors) for (const k of ['r', 'g', 'b']) s.u16(Math.round(Math.max(0, Math.min(1, Number(c.attrs[k] ?? 0))) * 65535));
  });
}

function writeObject(s: Sink, el: XmlElement, nextId: () => number): void {
  const tag = OBJECTS[el.name];
  if (tag === undefined) return;
  s.u16(tag);
  s.u32(el.attrs.id !== undefined ? Number(el.attrs.id) : nextId());
  const styles = new Map<number, { font: number; face: number; size: number }>();
  for (const [name, value] of Object.entries(el.attrs)) {
    if (name === 'id') continue;
    const st = Object.entries(STYLE_PARTS).find(([, names]) => names.includes(name));
    if (st && el.name === 'CDXML') {
      const t = Number(st[0]);
      const cur = styles.get(t) ?? { font: 0, face: 0, size: 200 };
      const i = st[1].indexOf(name);
      if (i === 0) cur.font = Number(value);
      else if (i === 1) cur.face = Number(value);
      else cur.size = Math.round(Number(value) * 20);
      styles.set(t, cur);
      continue;
    }
    const e = encodeProp(name, value);
    if (e) putProp(s, e.tag, e.d);
  }
  for (const [t, st] of styles) {
    putProp(s, t, data((x) => {
      x.u16(st.font);
      x.u16(st.face);
      x.u16(st.size);
      x.u16(3);
    }));
  }
  if (el.name === 't') textProps(s, el);
  for (const c of el.children) {
    if (c.name === 'fonttable') putProp(s, TAG_FONT_TABLE, fontTable(c));
    else if (c.name === 'colortable') putProp(s, TAG_COLOR_TABLE, colorTable(c));
  }
  for (const c of el.children) writeObject(s, c, nextId);
  s.u16(0);
}

/** Binary CDX of a CDXML element tree. */
export function cdxFromTree(root: XmlElement): Uint8Array {
  if (root.name !== 'CDXML') throw new Error('Not a CDXML document');
  let max = 0;
  const scan = (el: XmlElement) => {
    if (OBJECTS[el.name] !== undefined && el.attrs.id) max = Math.max(max, Number(el.attrs.id) || 0);
    el.children.forEach(scan);
  };
  scan(root);
  const s = new Sink();
  s.bytes(utf8.encode(CDX_HEADER));
  s.u32(0x01020304); // reserved magic number
  s.u32(0); // table of contents pointer
  s.u32(0); // reserved
  s.u16(0); // reserved
  writeObject(s, root, () => ++max);
  return s.result();
}

/** The drawing as binary ChemDraw CDX. */
export function toCdx(mol: Molecule, o: CdxmlOptions): Uint8Array {
  return cdxFromTree(toCdxmlTree(mol, o));
}

// ------------------------------------------------------------------------------------ reader

class Source {
  pos = 0;
  readonly view: DataView;
  constructor(readonly b: Uint8Array) {
    this.view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  need(n: number): void {
    if (this.pos + n > this.b.length) throw new Error('CDX file is truncated');
  }
  u16(): number {
    this.need(2);
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  bytes(n: number): Uint8Array {
    this.need(n);
    const v = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return v;
  }
}

const fmt = (v: number) => String(Math.round(v * 1000) / 1000);

function readInt(d: Uint8Array, signed: boolean): number {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  if (d.length >= 4) return signed ? v.getInt32(0, true) : v.getUint32(0, true);
  if (d.length >= 2) return signed ? v.getInt16(0, true) : v.getUint16(0, true);
  if (d.length >= 1) return signed ? v.getInt8(0) : v.getUint8(0);
  return 0;
}

function int32s(d: Uint8Array, from = 0): number[] {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const out: number[] = [];
  for (let i = from; i + 4 <= d.length; i += 4) out.push(v.getInt32(i, true));
  return out;
}

const nameOf = (table: Record<string, number>, v: number) => Object.entries(table).find(([, x]) => x === v)?.[0];

function flagNames(table: Record<string, number>, v: number): string {
  if (v === 0) return nameOf(table, 0) ?? '0';
  const out = Object.entries(table).filter(([, bit]) => bit && (v & bit) === bit).map(([k]) => k);
  return out.join(' ');
}

/** CDXML attribute value of a CDX property (null: not understood). */
function decodeProp(name: string, p: Prop, d: Uint8Array): string | null {
  const c = (v: number) => fmt(v / 65536);
  switch (p.kind) {
    case 'int':
      return String(readInt(d, !!p.signed));
    case 'enum': {
      let v = readInt(d, !!p.signed);
      if (name === 'DoublePosition') v |= 0x100;
      return nameOf(p.table!, v) ?? null;
    }
    case 'flags': {
      const v = readInt(d, false);
      if (name === 'Order' && v === 0xffff) return 'any';
      return flagNames(p.table!, v);
    }
    case 'coord':
      return c(readInt(d, true));
    case 'pt2': {
      const [y, x] = int32s(d);
      return x === undefined ? null : `${c(x)} ${c(y)}`;
    }
    case 'pt3': {
      const [x, y, z] = int32s(d);
      return z === undefined ? null : `${c(x)} ${c(y)} ${c(z)}`;
    }
    case 'rect': {
      const [t, l, b, r] = int32s(d);
      return r === undefined ? null : `${c(l)} ${c(t)} ${c(r)} ${c(b)}`;
    }
    case 'str': {
      if (d.length < 2) return decode1252(d);
      const n = readInt(d.subarray(0, 2), false);
      return decode1252(d.subarray(Math.min(d.length, 2 + n * 10)));
    }
    case 'id':
      return String(readInt(d, false));
    case 'ids': {
      const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
      const out: number[] = [];
      for (let i = 0; i + 4 <= d.length; i += 4) out.push(v.getUint32(i, true));
      return out.join(' ');
    }
    case 'countedIds': {
      const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
      const from = d.length % 4 === 2 ? 2 : 0;
      const out: number[] = [];
      for (let i = from; i + 4 <= d.length; i += 4) out.push(v.getUint32(i, true));
      return out.join(' ');
    }
    case 'curve': {
      const v = int32s(d, 2);
      const out: string[] = [];
      for (let i = 0; i + 1 < v.length; i += 2) out.push(`${c(v[i + 1])} ${c(v[i])}`);
      return out.join(' ');
    }
    case 'implied':
      return d.length === 0 || readInt(d, false) !== 0 ? 'yes' : 'no';
    case 'tenths':
      return fmt(readInt(d, true) / 10);
    case 'angle':
      // Old files: tenths of a degree in two bytes.
      return d.length === 2 ? fmt(readInt(d, false) / 10) : fmt(readInt(d, true) / 65536);
    case 'spacing':
      return fmt(readInt(d, false) / 10);
    case 'lineHeight': {
      const v = readInt(d, false);
      if (d.length === 2) return v === 1 ? 'auto' : v === 0 ? null : fmt(v / 20);
      return v === 1 ? 'auto' : v === 0 ? null : c(v);
    }
    case 'charge':
      return d.length >= 4 ? fmt(readInt(d, true) / 0x1000000) : String(readInt(d, true));
  }
}

/** <s> elements of a CDXString (style runs over the decoded text). */
function stringRuns(d: Uint8Array, decode: (b: Uint8Array) => string): XmlElement[] {
  if (d.length < 2) return [];
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const n = v.getUint16(0, true);
  if (d.length < 2 + n * 10) return [{ name: 's', attrs: {}, children: [], text: decode(d) }];
  const bytes = d.subarray(2 + n * 10);
  const runs: Run[] = [];
  for (let i = 0; i < n; i++) {
    const o = 2 + i * 10;
    runs.push({ start: v.getUint16(o, true), font: v.getUint16(o + 2, true), face: v.getUint16(o + 4, true), size: v.getUint16(o + 6, true), color: v.getUint16(o + 8, true) });
  }
  if (!runs.length) return [{ name: 's', attrs: {}, children: [], text: decode(bytes) }];
  return runs.map((r, i) => {
    const end = i + 1 < runs.length ? runs[i + 1].start : bytes.length;
    const attrs: Record<string, string> = { font: String(r.font === 0xffff ? -1 : r.font), size: fmt(r.size / 20) };
    if (r.color !== 3) attrs.color = String(r.color);
    if (r.face) attrs.face = String(r.face);
    return { name: 's', attrs, children: [], text: decode(bytes.subarray(Math.min(r.start, bytes.length), Math.max(r.start, end))) };
  });
}

function readFontTable(d: Uint8Array): XmlElement {
  const src = new Source(d);
  const fonts: XmlElement[] = [];
  src.u16();
  const n = src.u16();
  for (let i = 0; i < n; i++) {
    const id = src.u16();
    const charset = src.u16();
    const name = src.bytes(src.u16());
    fonts.push({
      name: 'font',
      attrs: { id: String(id), charset: charset === 65001 ? 'utf-8' : 'iso-8859-1', name: charset === 65001 ? utf8d.decode(name) : decode1252(name) },
      children: [],
      text: '',
    });
  }
  return { name: 'fonttable', attrs: {}, children: fonts, text: '' };
}

function readColorTable(d: Uint8Array): XmlElement {
  const src = new Source(d);
  const n = src.u16();
  const colors: XmlElement[] = [];
  for (let i = 0; i < n; i++) {
    const [r, g, b] = [src.u16(), src.u16(), src.u16()].map((x) => fmt(x / 65535));
    colors.push({ name: 'color', attrs: { r, g, b }, children: [], text: '' });
  }
  return { name: 'colortable', attrs: {}, children: colors, text: '' };
}

function readObject(src: Source, tag: number, depth: number): XmlElement {
  if (depth > 64) throw new Error('CDX objects nested too deeply');
  const id = src.u32();
  const el: XmlElement = { name: OBJECT_NAMES.get(tag) ?? `cdx-object-${tag.toString(16)}`, attrs: { id: String(id) }, children: [], text: '' };
  const tables: XmlElement[] = [];
  let legacy: XmlElement[] | null = null;
  let modern: XmlElement[] | null = null;
  for (;;) {
    const t = src.u16();
    if (t === 0) break;
    if (t & 0x8000) {
      el.children.push(readObject(src, t, depth + 1));
      continue;
    }
    let len = src.u16();
    if (len === 0xffff) len = src.u32();
    const d = src.bytes(len);
    if (t === TAG_FONT_TABLE) tables.push(readFontTable(d));
    else if (t === TAG_COLOR_TABLE) tables.push(readColorTable(d));
    else if (t === TAG_TEXT) legacy = stringRuns(d, decode1252);
    else if (t === TAG_UTF8_TEXT) modern = stringRuns(d, (b) => utf8d.decode(b));
    else if (STYLE_PARTS[t] && d.length >= 6) {
      const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
      const [font, face, size] = STYLE_PARTS[t];
      el.attrs[font] = String(v.getUint16(0, true));
      el.attrs[face] = String(v.getUint16(2, true));
      el.attrs[size] = fmt(v.getUint16(4, true) / 20);
    } else if (SPLIT_STYLE.has(t)) {
      const [name, part] = SPLIT_STYLE.get(t)!;
      const v = readInt(d, false);
      el.attrs[name] = part === 'size' ? fmt(v / 20) : String(v);
    } else {
      const known = PROP_BY_TAG.get(t);
      if (!known) continue;
      const value = decodeProp(known[0], known[1], d);
      if (value !== null) el.attrs[known[0]] = value;
    }
  }
  const text = modern ?? legacy;
  if (text) el.children.unshift(...text);
  el.children.unshift(...tables);
  return el;
}

/** True if the bytes start like a CDX file. */
export function isCdx(b: Uint8Array): boolean {
  return b.length >= 8 && decode1252(b.subarray(0, 8)) === CDX_HEADER;
}

/** The CDXML element tree of a binary CDX file. */
export function cdxToTree(b: Uint8Array): XmlElement {
  if (!isCdx(b)) throw new Error('Not a ChemDraw CDX file');
  const src = new Source(b);
  // Header: 8 bytes signature, 4 bytes magic number, 10 reserved bytes.
  src.pos = 22;
  const tag = src.u16();
  if (tag !== OBJECTS.CDXML) throw new Error('CDX file has no document object');
  const root = readObject(src, tag, 0);
  root.name = 'CDXML';
  return root;
}

/** Reads a binary ChemDraw CDX file. */
export function parseCdx(b: Uint8Array, style: DrawingStyle | null = null): Molecule {
  return parseCdxmlTree(cdxToTree(b), style);
}
