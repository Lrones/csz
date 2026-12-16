import type { Abbreviation } from './abbreviations';
import { allowedValences, isElementSymbol } from './elements';

/**
 * Composite atom labels built from element symbols and group names (PPh2, SiMe3, ZnCl_2^{2+},
 * CH2CH2OH, C(CH3)3...), read the way contracted labels are read in structure diagrams
 * (IUPAC 2008 graphical representation standards):
 *
 * - The first element written is the atom that bonds to the drawing (head). A leading H or a
 *   counted group is skipped (HO, Ph2P, Me3Si: O, P and Si are the heads).
 * - The rest is a linear chain: H, halogens and groups (with counts) hang on the current chain
 *   atom; another polyvalent element starts the next chain atom; parentheses make a branch.
 * - Multiple bonds only where written (= or ≡); valences are checked, anything that does not
 *   fit is not guessed (the label stays free text).
 * - Element and group of the same spelling (Pr, Ac, Ts): the element as head, else the group.
 *   A longer element symbol wins over a prefixed group (PtBu2 = Pt + 2 Bu; write P(tBu)_2).
 * - Markup: _x or _{..} subscript, ^x or ^{..} superscript. Digits after a symbol are counts,
 *   a final ^{2+} (or a plain final 2+, the digit right before the sign) is the charge of the
 *   whole group, ^{13} before an element an isotope. Any other markup is typography only.
 */

/** One displayed character run: normal, subscript, superscript or italic (isomer prefix). */
export interface Seg {
  text: string;
  kind: 'normal' | 'sub' | 'sup' | 'italic';
  /** Part of the head symbol: the bond to the label points at it. */
  anchor?: boolean;
  /** Rest of the group name the anchor letter belongs to (the P of a reversed Ph): same atom, same colour. */
  head?: boolean;
  /** Bold (free text only: **3a**, compound numbers inside notes). */
  bold?: boolean;
}

export interface ParsedLabel extends Abbreviation {
  parsed: true;
  /** Element of the head atom. */
  head: string;
  /** Explicit hydrogens on the head atom. */
  headH: number;
  /** Total charge of the group (formally on the head atom). */
  charge: number;
  /** Bonds the head atom can still take to the drawing (Infinity for metals). */
  maxBonds: number;
  /** Numbers of drawing bonds that saturate the head exactly (null: any, e.g. metals). */
  bondOptions: number[] | null;
  /** Display, written from left to right (bond from the left) and reversed (bond from the right). */
  forward: Seg[];
  backward: Seg[];
}

interface Char {
  ch: string;
  kind: 'normal' | 'sub' | 'sup';
}

/** Resolves _x, _{..}, ^x, ^{..} into characters with their script level. */
export function markupChars(label: string): Char[] | null {
  const out: Char[] = [];
  for (let i = 0; i < label.length; i++) {
    const c = label[i];
    if (c === '_' || c === '^') {
      const kind = c === '_' ? 'sub' : 'sup';
      if (label[i + 1] === '{') {
        const end = label.indexOf('}', i + 2);
        if (end < 0) return null;
        for (const ch of label.slice(i + 2, end)) out.push({ ch, kind });
        i = end;
      } else if (i + 1 < label.length) {
        out.push({ ch: label[++i], kind });
      } else return null;
    } else out.push({ ch: c, kind: 'normal' });
  }
  return out;
}

/** Greek letters and a few signs typed by name: \alpha -> α, \Delta -> Δ, \deg -> °. */
export const TEXT_SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ',
  phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Alpha: 'Α', Beta: 'Β', Gamma: 'Γ', Delta: 'Δ', Epsilon: 'Ε', Zeta: 'Ζ', Eta: 'Η', Theta: 'Θ', Iota: 'Ι', Kappa: 'Κ',
  Lambda: 'Λ', Mu: 'Μ', Nu: 'Ν', Xi: 'Ξ', Omicron: 'Ο', Pi: 'Π', Rho: 'Ρ', Sigma: 'Σ', Tau: 'Τ', Upsilon: 'Υ',
  Phi: 'Φ', Chi: 'Χ', Psi: 'Ψ', Omega: 'Ω',
  deg: '°', pm: '±', times: '×', ddagger: '‡', dagger: '†', to: '→', eq: '⇌', hbar: 'ℏ', approx: '≈', le: '≤', ge: '≥',
};

/**
 * Replaces \name by its symbol (letters only, longest name; unknown names stay as typed).
 * "\deg C" gives "°C": the space after \deg is dropped, as the degree sign belongs to the unit.
 */
export function expandSymbols(text: string): string {
  return text.replace(/\\deg (?=[CFK]\b)/g, '\\deg').replace(/\\([A-Za-z]+)/g, (m, name: string) => {
    for (let n = name.length; n > 0; n--) {
      const sym = TEXT_SYMBOLS[name.slice(0, n)];
      if (sym) return sym + name.slice(n);
    }
    return m;
  });
}

/**
 * Display segments of one line of a free text box: \name symbols, *italic* (cis, n-Bu, J), and
 * the sub- and superscript markup _x, _{..}, ^x, ^{..}. A lone * stays a star (π*, C*).
 * Italic applies to normal-level text. **bold** marks bold parts (compound numbers in notes).
 */
export function textSegs(line: string): Seg[] {
  // **bold** first: split into bold and plain parts, each read for italics and markup.
  if (line.includes('**')) {
    const out: Seg[] = [];
    const parts = line.split(/\*\*(?=\S)(.+?)\*\*/);
    parts.forEach((part, i) => {
      if (part) out.push(...textSegsPlain(part).map((sg) => (i % 2 ? { ...sg, bold: true } : sg)));
    });
    return merge(out);
  }
  return textSegsPlain(line);
}

function textSegsPlain(line: string): Seg[] {
  const text = expandSymbols(line);
  const out: Seg[] = [];
  // Split into italic and upright parts: *...* with something inside that does not start with a space.
  const re = /\*([^*\s][^*]*)\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(...markupSegs(text.slice(last, m.index)));
    out.push(...markupSegs(m[1]).map((sg) => (sg.kind === 'normal' ? { ...sg, kind: 'italic' as const } : sg)));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(...markupSegs(text.slice(last)));
  return merge(out);
}

/** Display segments of free text with markup (plain digits stay as typed). */
export function markupSegs(label: string): Seg[] {
  const chars = markupChars(label) ?? [...label].map((ch) => ({ ch, kind: 'normal' as const }));
  return merge(chars.map((c) => ({ text: c.ch, kind: c.kind })));
}

function merge(segs: Seg[]): Seg[] {
  const out: Seg[] = [];
  for (const s of segs) {
    const last = out[out.length - 1];
    if (last && last.kind === s.kind && !!last.anchor === !!s.anchor && !!last.bold === !!s.bold) last.text += s.text;
    else out.push({ ...s });
  }
  return out;
}

type Item =
  | { t: 'el'; el: string; n: number; iso?: number }
  | { t: 'H'; n: number }
  | { t: 'grp'; g: Abbreviation; n: number }
  | { t: 'branch'; items: Item[]; n: number }
  | { t: 'bond'; order: 2 | 3 };

const TERMINAL = new Set(['H', 'F', 'Cl', 'Br', 'I']);
const AMBIGUOUS_OK = /^[A-Z][a-z]?$/;

class Tokenizer {
  i = 0;
  sawHead = false;
  constructor(
    private readonly c: Char[],
    private readonly groups: Map<string, Abbreviation>,
    private readonly maxGroupLen: number,
  ) {}

  private normalText(from: number, len: number): string | null {
    let s = '';
    for (let k = from; k < from + len; k++) {
      if (k >= this.c.length || this.c[k].kind !== 'normal') return null;
      s += this.c[k].ch;
    }
    return s;
  }

  private count(): number {
    let s = '';
    while (this.i < this.c.length && /[0-9]/.test(this.c[this.i].ch) && this.c[this.i].kind !== 'sup') s += this.c[this.i++].ch;
    return s ? Number(s) : 1;
  }

  /** Items up to the end or the closing parenthesis. */
  seq(depth: number): Item[] | null {
    const items: Item[] = [];
    let iso: number | undefined;
    while (this.i < this.c.length) {
      const { ch, kind } = this.c[this.i];
      if (kind === 'sup') {
        // Isotope: superscript digits right before an element.
        let s = '';
        while (this.i < this.c.length && this.c[this.i].kind === 'sup' && /[0-9]/.test(this.c[this.i].ch)) s += this.c[this.i++].ch;
        if (!s) return null;
        iso = Number(s);
        continue;
      }
      if (kind === 'sub') return null; // a subscript that is not a count
      if (ch === '(') {
        this.i++;
        const inner = this.seq(depth + 1);
        if (!inner || this.c[this.i]?.ch !== ')') return null;
        this.i++;
        items.push({ t: 'branch', items: inner, n: this.count() });
        continue;
      }
      if (ch === ')') return depth > 0 ? items : null;
      if (ch === '=' || ch === '≡' || ch === '#') {
        this.i++;
        items.push({ t: 'bond', order: ch === '=' ? 2 : 3 });
        continue;
      }
      // Longest group name and longest element symbol starting here.
      let grp: Abbreviation | undefined;
      for (let len = Math.min(this.maxGroupLen, this.c.length - this.i); len >= 1 && !grp; len--) {
        const s = this.normalText(this.i, len);
        if (s && this.groups.has(s) && (this.i + len >= this.c.length || !/[a-z]/.test(this.c[this.i + len].ch))) grp = this.groups.get(s);
      }
      const two = this.normalText(this.i, 2);
      const el = two && /^[A-Z][a-z]$/.test(two) && isElementSymbol(two) ? two : /^[A-Z]$/.test(ch) && isElementSymbol(ch) ? ch : null;
      const gl = grp?.label.length ?? 0;
      const useGroup = grp && (!el || gl > el.length || (gl === el.length && AMBIGUOUS_OK.test(grp.label) && this.sawHead));
      if (useGroup) {
        this.i += gl;
        items.push({ t: 'grp', g: grp!, n: this.count() });
      } else if (el) {
        this.i += el.length;
        if (el === 'H' && iso === undefined) items.push({ t: 'H', n: this.count() });
        else {
          if (depth === 0) this.sawHead = true;
          items.push({ t: 'el', el, n: this.count(), iso });
        }
      } else return null;
      iso = undefined;
    }
    return depth === 0 && iso === undefined ? items : null;
  }
}

interface Node {
  el: string;
  iso?: number;
  h: number;
  charge: number;
  /** Bonded chain/terminal atoms (with order) and groups, in written order. */
  subs: ({ t: 'atom'; node: Node; order: number; n?: number } | { t: 'grp'; g: Abbreviation })[];
  /** Branches written in parentheses, kept for display. */
  display: DisplayPart[];
  /**
   * Last atom of a repeated chain unit such as (CH2)_9: the unit is written once with its count;
   * the first `unitLen` display parts belong to the unit.
   */
  repeat?: { n: number; unitLen: number };
}

type DisplayPart =
  | { t: 'H'; n: number }
  | { t: 'grp'; label: string; n: number }
  | { t: 'el'; el: string; iso?: number; n: number }
  | { t: 'branch'; dummy: Node; chain: Node[]; n: number }
  | { t: 'next' };

const newNode = (el: string, iso?: number): Node => ({ el, iso, h: 0, charge: 0, subs: [], display: [] });

/**
 * Builds the chain from `items`, hung on `start` (null: the items begin with the head, which
 * is returned). Returns the chain atoms in order, or null when the label is not a structure.
 */
function build(items: Item[], start: Node | null): Node[] | null {
  const chain: Node[] = [];
  let cur = start;
  let order = 1;
  for (const it of items) {
    if (it.t === 'bond') {
      if (!cur) return null;
      order = it.order;
      continue;
    }
    if (it.t !== 'el' && order !== 1) return null; // = or ≡ must lead to an element
    if (it.t === 'H') {
      if (!cur) return null;
      cur.h += it.n;
      cur.display.push({ t: 'H', n: it.n });
    } else if (it.t === 'grp') {
      if (!cur) return null;
      for (let k = 0; k < it.n; k++) cur.subs.push({ t: 'grp', g: it.g });
      cur.display.push({ t: 'grp', label: it.g.label, n: it.n });
    } else if (it.t === 'branch' && cur && it.n > 1 && repeatUnit(it.items)) {
      // A divalent unit with a count continues the chain: CH3(CH2)_8–, (CH2)_9CH3.
      let last = cur;
      let unitLen = 0;
      for (let k = 0; k < it.n; k++) {
        const c = build(it.items, null);
        if (!c || c.length !== 1) return null;
        last.subs.push({ t: 'atom', node: c[0], order: 1 });
        if (k === 0) cur.display.push({ t: 'next' });
        unitLen = c[0].display.length;
        last = c[0];
      }
      last.repeat = { n: it.n, unitLen };
      chain.push(last);
      cur = last;
    } else if (it.t === 'branch') {
      if (!cur) return null;
      // Built on a stand-in atom, then hung on the current one n times.
      let shown: { dummy: Node; chain: Node[] } | null = null;
      for (let k = 0; k < it.n; k++) {
        const dummy = newNode('*');
        const c = build(it.items, dummy);
        if (!c || (!c.length && !dummy.subs.length)) return null;
        cur.subs.push(...dummy.subs);
        cur.h += dummy.h;
        shown ??= { dummy, chain: c };
      }
      cur.display.push({ t: 'branch', ...shown!, n: it.n });
    } else {
      if (!cur) {
        if (it.n !== 1) return null;
        cur = newNode(it.el, it.iso);
        chain.push(cur);
        continue;
      }
      if (TERMINAL.has(it.el) || it.n > 1) {
        // Halogens, and atoms with a count, are end atoms on the current chain atom.
        for (let k = 0; k < it.n; k++) cur.subs.push({ t: 'atom', node: newNode(it.el, it.iso), order });
        cur.display.push({ t: 'el', el: it.el, iso: it.iso, n: it.n });
      } else {
        const next = newNode(it.el, it.iso);
        cur.subs.push({ t: 'atom', node: next, order });
        cur.display.push({ t: 'next' });
        chain.push(next);
        cur = next;
      }
      order = 1;
    }
  }
  if (order !== 1) return null;
  return chain;
}

/** A unit like CH2, CF2, O or NH that takes two chain bonds and may be repeated: (CH2)_9. */
function repeatUnit(items: Item[]): boolean {
  const [first, ...rest] = items;
  if (!first || first.t !== 'el' || first.n !== 1 || TERMINAL.has(first.el)) return false;
  let used = 2;
  for (const it of rest) {
    if (it.t === 'H') used += it.n;
    else if (it.t === 'el' && TERMINAL.has(it.el)) used += it.n;
    else return false;
  }
  return !!allowedValences(first.el, 0)?.includes(used);
}

/** Bond orders around a node: to its parent (`up`) plus its own substituents and H. */
function valenceUsed(n: Node, up: number): number {
  return up + n.h + n.subs.reduce((s, x) => s + (x.t === 'grp' ? 1 : x.order), 0);
}

/** Checks every atom; returns the head's possible numbers of drawing bonds (null: any). */
function checkValences(n: Node, up: number, isHead: boolean, charge: number): number[] | null | false {
  const used = valenceUsed(n, up);
  const allowed = allowedValences(n.el, isHead ? charge : 0);
  let options: number[] | null = null;
  if (allowed) {
    if (isHead) {
      options = allowed.filter((x) => x >= used).map((x) => x - used);
      if (!options.length) return false;
    } else if (!allowed.includes(used)) return false;
  }
  for (const s of n.subs) if (s.t === 'atom' && checkValences(s.node, s.order, false, 0) === false) return false;
  return options;
}

function atomSmiles(n: Node, charge: number): string {
  const ch = charge ? (charge > 0 ? '+' : '-') + (Math.abs(charge) > 1 ? Math.abs(charge) : '') : '';
  return `[${n.iso ?? ''}${n.el}${n.h ? 'H' + (n.h > 1 ? n.h : '') : ''}${ch}]`;
}

function smiles(n: Node, charge = 0): string {
  const parts = n.subs.map((s) =>
    s.t === 'grp' ? s.g.smiles : (s.order === 2 ? '=' : s.order === 3 ? '#' : '') + smiles(s.node),
  );
  const last = parts.pop();
  return atomSmiles(n, charge) + parts.map((p) => `(${p})`).join('') + (last ?? '');
}

function addFormula(n: Node, f: Record<string, number>): void {
  f[n.el] = (f[n.el] ?? 0) + 1;
  if (n.h) f.H = (f.H ?? 0) + n.h;
  for (const s of n.subs) {
    if (s.t === 'atom') addFormula(s.node, f);
    else for (const [el, k] of Object.entries(s.g.formula)) f[el] = (f[el] ?? 0) + k;
  }
}

// ------------------------------------------------------------------ display

const count = (n: number): Seg[] => (n > 1 ? [{ text: String(n), kind: 'sub' }] : []);
const iso = (m?: number): Seg[] => (m ? [{ text: String(m), kind: 'sup' }] : []);

function groupSegs(label: string): Seg[] {
  const out: Seg[] = [];
  for (let i = 0; i < label.length; i++) {
    const ch = label[i];
    const kind: Seg['kind'] = /[0-9]/.test(ch) ? 'sub' : /[ist]/.test(ch) && /^(Pr|Bu)/.test(label.slice(i + 1)) ? 'italic' : 'normal';
    out.push({ text: ch, kind });
  }
  return out;
}

/** What a branch stand-in carries directly (P(tBu)2: tBu), forward or reversed. */
function partSegs(dummy: Node, reversed: boolean): Seg[] {
  const out: Seg[] = [];
  const parts = dummy.display.filter((d) => d.t !== 'next');
  for (const d of reversed ? [...parts].reverse() : parts) {
    if (d.t === 'H') out.push({ text: 'H', kind: 'normal' }, ...count(d.n));
    else if (d.t === 'grp') out.push(...groupSegs(d.label), ...count(d.n));
    else if (d.t === 'el') out.push(...iso(d.iso), { text: d.el, kind: 'normal' }, ...count(d.n));
  }
  return out;
}

/** A chain written forward: symbol, H, then what hangs on it, then the next chain atom. */
function forwardSegs(chain: Node[], anchorFirst: boolean): Seg[] {
  const out: Seg[] = [];
  chain.forEach((n, i) => {
    const unit = n.repeat ? n.display.slice(0, n.repeat.unitLen) : [];
    const own = n.repeat ? n.display.slice(n.repeat.unitLen) : n.display;
    if (n.repeat) {
      out.push({ text: '(', kind: 'normal' }, ...iso(n.iso), { text: n.el, kind: 'normal' });
      for (const d of unit) {
        if (d.t === 'H') out.push({ text: 'H', kind: 'normal' }, ...count(d.n));
        else if (d.t === 'el') out.push(...iso(d.iso), { text: d.el, kind: 'normal' }, ...count(d.n));
      }
      out.push({ text: ')', kind: 'normal' }, ...count(n.repeat.n));
    } else {
      out.push(...iso(n.iso), { text: n.el, kind: 'normal', anchor: anchorFirst && i === 0 });
      // H first (CH2Cl, NHMe), then substituents and branches in written order.
      const hs = n.display.filter((d) => d.t === 'H').reduce((s, d) => s + (d as { n: number }).n, 0);
      if (hs) out.push({ text: 'H', kind: 'normal' }, ...count(hs));
    }
    for (const d of own) {
      if (d.t === 'grp') out.push(...groupSegs(d.label), ...count(d.n));
      else if (d.t === 'el') out.push(...iso(d.iso), { text: d.el, kind: 'normal' }, ...count(d.n));
      else if (d.t === 'branch') {
        out.push({ text: '(', kind: 'normal' }, ...partSegs(d.dummy, false), ...forwardSegs(d.chain, false), { text: ')', kind: 'normal' }, ...count(d.n));
      }
    }
    const next = chain[i + 1];
    if (next) {
      const sub = n.subs.find((s) => s.t === 'atom' && s.node === next) as { order: number } | undefined;
      if (sub && sub.order === 2) out.push({ text: '=', kind: 'normal' });
      if (sub && sub.order === 3) out.push({ text: '≡', kind: 'normal' });
    }
  });
  return out;
}

/** The same chain written from the right (HOH2CH2C, Ph2P, (H3C)3C): units reversed. */
function backwardSegs(chain: Node[], anchorLast: boolean): Seg[] {
  const out: Seg[] = [];
  for (let i = chain.length - 1; i >= 0; i--) {
    const n = chain[i];
    const prev = chain[i + 1];
    if (prev) {
      const sub = n.subs.find((s) => s.t === 'atom' && s.node === prev) as { order: number } | undefined;
      if (sub && sub.order === 2) out.push({ text: '=', kind: 'normal' });
      if (sub && sub.order === 3) out.push({ text: '≡', kind: 'normal' });
    }
    const unit = n.repeat ? n.display.slice(0, n.repeat.unitLen) : [];
    const own = n.repeat ? n.display.slice(n.repeat.unitLen) : n.display;
    const subs = own.filter((d) => d.t !== 'H' && d.t !== 'next').reverse();
    for (const d of subs) {
      if (d.t === 'grp') out.push(...groupSegs(d.label), ...count(d.n));
      else if (d.t === 'el') out.push(...iso(d.iso), { text: d.el, kind: 'normal' }, ...count(d.n));
      else if (d.t === 'branch') {
        out.push({ text: '(', kind: 'normal' }, ...backwardSegs(d.chain, false), ...partSegs(d.dummy, true), { text: ')', kind: 'normal' }, ...count(d.n));
      }
    }
    if (n.repeat) {
      // Reversed unit: (H2C)_9.
      out.push({ text: '(', kind: 'normal' });
      for (const d of [...unit].reverse()) {
        if (d.t === 'H') out.push({ text: 'H', kind: 'normal' }, ...count(d.n));
        else if (d.t === 'el') out.push(...iso(d.iso), { text: d.el, kind: 'normal' }, ...count(d.n));
      }
      out.push(...iso(n.iso), { text: n.el, kind: 'normal' }, { text: ')', kind: 'normal' }, ...count(n.repeat.n));
      continue;
    }
    const hs = n.display.filter((d) => d.t === 'H').reduce((s, d) => s + (d as { n: number }).n, 0);
    if (hs) out.push({ text: 'H', kind: 'normal' }, ...count(hs));
    out.push(...iso(n.iso), { text: n.el, kind: 'normal', anchor: anchorLast && i === 0 });
  }
  return out;
}

function chargeSegs(charge: number): Seg[] {
  if (!charge) return [];
  const n = Math.abs(charge);
  return [{ text: (n > 1 ? String(n) : '') + (charge > 0 ? '+' : '−'), kind: 'sup' }];
}

// ------------------------------------------------------------------ entry point

/**
 * Reads a composite label, or returns null when it is not a structure (it is then used as
 * free text). `groups` are the known group abbreviations by label.
 */
export function parseLabel(label: string, groups: Map<string, Abbreviation>): ParsedLabel | null {
  const raw = markupChars(label.trim());
  if (!raw || !raw.length) return null;
  const chars = raw.map((c) => (c.ch === '−' || c.ch === '–' ? { ...c, ch: '-' } : c));
  // Charge at the end: ^{2+} / ^+ (superscript), or plain "2+" (digit right before the sign).
  let charge = 0;
  let end = chars.length;
  const last = chars[end - 1];
  if (last.ch === '+' || last.ch === '-') {
    const sign = last.ch === '+' ? 1 : -1;
    end--;
    let digits = '';
    if (last.kind === 'sup') {
      while (end > 0 && chars[end - 1].kind === 'sup' && /[0-9]/.test(chars[end - 1].ch)) digits = chars[--end].ch + digits;
    } else if (end > 1 && /[0-9]/.test(chars[end - 1].ch) && chars[end - 1].kind === 'normal') {
      digits = chars[--end].ch;
    }
    charge = sign * (digits ? Number(digits) : 1);
  }
  const body = chars.slice(0, end);
  if (!body.length || body.some((c) => c.ch === '+' || c.ch === '-' || /\s/.test(c.ch))) return null;
  const maxLen = Math.max(...[...groups.keys()].map((k) => k.length));
  const tok = new Tokenizer(body, groups, maxLen);
  const items = tok.seq(0);
  if (!items || tok.i !== body.length) return null;
  // Head: the first element at the top level; what comes before it hangs on it (HO, Ph2P).
  const hi = items.findIndex((it) => it.t === 'el');
  if (hi < 0) return null;
  const prefix = items.slice(0, hi);
  if (prefix.some((it) => it.t === 'bond' || (it.t === 'el' && !TERMINAL.has(it.el)))) return null;
  const chain = build([items[hi], ...prefix, ...items.slice(hi + 1)], null);
  if (!chain || !chain.length) return null;
  const head = chain[0];
  // A head with nothing else is a plain element, not a group.
  if (!head.h && !head.subs.length && !charge) return null;
  head.charge = charge;
  const options = checkValences(head, 0, true, charge);
  if (options === false) return null;
  const formula: Record<string, number> = {};
  addFormula(head, formula);
  return {
    parsed: true,
    label,
    smiles: smiles(head, charge),
    formula,
    head: head.el,
    headH: head.h,
    charge,
    maxBonds: options ? Math.min(...options.filter((x) => x > 0), Math.max(...options)) : Infinity,
    bondOptions: options,
    forward: merge([...forwardSegs(chain, true), ...chargeSegs(charge)]),
    backward: merge([...backwardSegs(chain, true), ...chargeSegs(charge)]),
  };
}
