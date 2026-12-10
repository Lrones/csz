import { parseXml, type XmlElement } from './xml';

/**
 * PDF and EPS export. Both are written from the SVG that CSZ renders for export (text already
 * turned into outlines in the built-in fonts), so they look exactly like the SVG: every line,
 * curve and glyph stays vector. Works on the subset of SVG that render.ts writes: <g>, <path>,
 * <line>, <polygon>, <polyline>, <circle>, <ellipse>, <rect> (with rx), transforms, dashes,
 * linear gradients on lines (the colour blend of half-coloured bonds, written as short pieces)
 * and masks made of a white rectangle with black lines (the gaps where bonds cross, written as
 * clipping paths).
 */

type Seg = ['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];
type RGB = [number, number, number];
type Matrix = [number, number, number, number, number, number];

interface Paint {
  fill?: RGB | 'none' | string;
  stroke?: RGB | 'none' | string;
  width: number;
  cap: 0 | 1 | 2;
  join: 0 | 1 | 2;
  dash: number[];
  evenOdd: boolean;
}

export type Cmd =
  | { t: 'save' }
  | { t: 'restore' }
  | { t: 'clip'; d: Seg[]; evenOdd: boolean }
  | { t: 'draw'; d: Seg[]; fill?: RGB; stroke?: RGB; width: number; cap: number; join: number; dash: number[]; evenOdd: boolean };

export interface VectorPicture {
  /** Page size in pt. */
  width: number;
  height: number;
  /** User space → page (pt, y down). */
  base: Matrix;
  cmds: Cmd[];
}

const NAMED: Record<string, RGB> = { black: [0, 0, 0], white: [1, 1, 1], red: [1, 0, 0], green: [0, 0.5, 0], blue: [0, 0, 1], gray: [0.5, 0.5, 0.5], grey: [0.5, 0.5, 0.5] };

function rgb(v: string | undefined): RGB | 'none' | string | undefined {
  if (v === undefined) return undefined;
  v = v.trim();
  if (v === 'none' || v === 'transparent') return 'none';
  if (v.startsWith('url(')) return v;
  const m = /var\([^,]+,\s*([^)]+)\)/.exec(v);
  if (m) v = m[1].trim();
  if (/^#[0-9a-f]{3}$/i.test(v)) return [1, 2, 3].map((i) => parseInt(v![i] + v![i], 16) / 255) as RGB;
  if (/^#[0-9a-f]{6}$/i.test(v)) return [1, 3, 5].map((i) => parseInt(v!.slice(i, i + 2), 16) / 255) as RGB;
  const f = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(v);
  if (f) return [Number(f[1]) / 255, Number(f[2]) / 255, Number(f[3]) / 255];
  return NAMED[v.toLowerCase()] ?? [0, 0, 0];
}

const mul = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
const ID: Matrix = [1, 0, 0, 1, 0, 0];

function parseTransform(s: string | undefined): Matrix {
  let m = ID;
  if (!s) return m;
  for (const [, fn, args] of s.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = args.split(/[\s,]+/).filter(Boolean).map(Number);
    let t: Matrix = ID;
    if (fn === 'translate') t = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0];
    else if (fn === 'scale') t = [v[0], 0, 0, v[1] ?? v[0], 0, 0];
    else if (fn === 'matrix' && v.length === 6) t = v as Matrix;
    else if (fn === 'rotate') {
      const a = ((v[0] ?? 0) * Math.PI) / 180;
      const [c, sn] = [Math.cos(a), Math.sin(a)];
      const r: Matrix = [c, sn, -sn, c, 0, 0];
      t = v.length >= 3 ? mul(mul([1, 0, 0, 1, v[1], v[2]], r), [1, 0, 0, 1, -v[1], -v[2]]) : r;
    }
    m = mul(m, t);
  }
  return m;
}

function apply(m: Matrix, d: Seg[]): Seg[] {
  if (m === ID) return d;
  const p = (x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  return d.map((s) => {
    if (s[0] === 'Z') return s;
    if (s[0] === 'C') return ['C', ...p(s[1], s[2]), ...p(s[3], s[4]), ...p(s[5], s[6])] as Seg;
    return [s[0], ...p(s[1], s[2])] as Seg;
  });
}

/** Elliptical arc (SVG endpoint form) as cubic Béziers. */
function arcToCubics(x1: number, y1: number, rx: number, ry: number, phi: number, large: boolean, sweep: boolean, x2: number, y2: number): Seg[] {
  if (!rx || !ry) return [['L', x2, y2]];
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const [c, s] = [Math.cos(phi), Math.sin(phi)];
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const xp = c * dx + s * dy;
  const yp = -s * dx + c * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * yp * yp + ry * ry * xp * xp)));
  const cxp = (k * rx * yp) / ry;
  const cyp = (-k * ry * xp) / rx;
  const cx = c * cxp - s * cyp + (x1 + x2) / 2;
  const cy = s * cxp + c * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  else if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)));
  const out: Seg[] = [];
  const h = (4 / 3) * Math.tan(dt / n / 4);
  const pt = (t: number): [number, number] => [cx + rx * Math.cos(t) * c - ry * Math.sin(t) * s, cy + rx * Math.cos(t) * s + ry * Math.sin(t) * c];
  const der = (t: number): [number, number] => [-rx * Math.sin(t) * c - ry * Math.cos(t) * s, -rx * Math.sin(t) * s + ry * Math.cos(t) * c];
  for (let i = 0; i < n; i++) {
    const a = t1 + (dt * i) / n;
    const b = t1 + (dt * (i + 1)) / n;
    const [p0, p3] = [pt(a), pt(b)];
    const [d0, d3] = [der(a), der(b)];
    out.push(['C', p0[0] + h * d0[0], p0[1] + h * d0[1], p3[0] - h * d3[0], p3[1] - h * d3[1], p3[0], p3[1]]);
  }
  // Exact end point (no rounding drift).
  const last = out[out.length - 1] as number[];
  [last[5], last[6]] = [x2, y2];
  return out;
}

/** SVG path data as absolute moves, lines and cubics. */
export function parsePath(d: string): Seg[] {
  const toks = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const out: Seg[] = [];
  let i = 0;
  let cmd = '';
  let [x, y, sx, sy] = [0, 0, 0, 0];
  let lastC: [number, number] | null = null;
  let lastQ: [number, number] | null = null;
  const num = () => Number(toks[i++]);
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    let nextC: [number, number] | null = null;
    let nextQ: [number, number] | null = null;
    if (C === 'Z') {
      out.push(['Z']);
      [x, y] = [sx, sy];
      cmd = '';
      if (i < toks.length && !/[a-zA-Z]/.test(toks[i])) i++;
      continue;
    }
    if (C === 'M') {
      [x, y] = [ox + num(), oy + num()];
      [sx, sy] = [x, y];
      out.push(['M', x, y]);
      cmd = rel ? 'l' : 'L';
    } else if (C === 'L') {
      [x, y] = [ox + num(), oy + num()];
      out.push(['L', x, y]);
    } else if (C === 'H') {
      x = ox + num();
      out.push(['L', x, y]);
    } else if (C === 'V') {
      y = oy + num();
      out.push(['L', x, y]);
    } else if (C === 'C' || C === 'S') {
      let c1: [number, number];
      if (C === 'C') c1 = [ox + num(), oy + num()];
      else c1 = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y];
      const c2: [number, number] = [ox + num(), oy + num()];
      const p: [number, number] = [ox + num(), oy + num()];
      out.push(['C', ...c1, ...c2, ...p]);
      [x, y] = p;
      nextC = c2;
    } else if (C === 'Q' || C === 'T') {
      let q: [number, number];
      if (C === 'Q') q = [ox + num(), oy + num()];
      else q = lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y];
      const p: [number, number] = [ox + num(), oy + num()];
      out.push(['C', x + ((q[0] - x) * 2) / 3, y + ((q[1] - y) * 2) / 3, p[0] + ((q[0] - p[0]) * 2) / 3, p[1] + ((q[1] - p[1]) * 2) / 3, ...p]);
      [x, y] = p;
      nextQ = q;
    } else if (C === 'A') {
      const [rx, ry, rot, large, sweep] = [num(), num(), num(), num(), num()];
      const p: [number, number] = [ox + num(), oy + num()];
      out.push(...arcToCubics(x, y, rx, ry, (rot * Math.PI) / 180, !!large, !!sweep, ...p));
      [x, y] = p;
    } else {
      i++; // unknown command: skip a token
    }
    lastC = nextC;
    lastQ = nextQ;
  }
  return out;
}

const K = 0.5522847498;
function ellipsePath(cx: number, cy: number, rx: number, ry: number): Seg[] {
  return [
    ['M', cx + rx, cy],
    ['C', cx + rx, cy + ry * K, cx + rx * K, cy + ry, cx, cy + ry],
    ['C', cx - rx * K, cy + ry, cx - rx, cy + ry * K, cx - rx, cy],
    ['C', cx - rx, cy - ry * K, cx - rx * K, cy - ry, cx, cy - ry],
    ['C', cx + rx * K, cy - ry, cx + rx, cy - ry * K, cx + rx, cy],
    ['Z'],
  ];
}

function rectPath(x: number, y: number, w: number, h: number, r = 0): Seg[] {
  if (r <= 0) return [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];
  r = Math.min(r, w / 2, h / 2);
  const k = r * (1 - K);
  return [
    ['M', x + r, y],
    ['L', x + w - r, y],
    ['C', x + w - k, y, x + w, y + k, x + w, y + r],
    ['L', x + w, y + h - r],
    ['C', x + w, y + h - k, x + w - k, y + h, x + w - r, y + h],
    ['L', x + r, y + h],
    ['C', x + k, y + h, x, y + h - k, x, y + h - r],
    ['L', x, y + r],
    ['C', x, y + k, x + k, y, x + r, y],
    ['Z'],
  ];
}

const n = (el: XmlElement, k: string, d = 0) => {
  const v = Number(el.attrs[k]);
  return Number.isFinite(v) ? v : d;
};

function geometry(el: XmlElement): Seg[] | null {
  switch (el.name) {
    case 'path':
      return parsePath(el.attrs.d ?? '');
    case 'line':
      return [['M', n(el, 'x1'), n(el, 'y1')], ['L', n(el, 'x2'), n(el, 'y2')]];
    case 'polygon':
    case 'polyline': {
      const v = (el.attrs.points ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
      const d: Seg[] = [];
      for (let i = 0; i + 1 < v.length; i += 2) d.push([i ? 'L' : 'M', v[i], v[i + 1]]);
      if (el.name === 'polygon' && d.length) d.push(['Z']);
      return d;
    }
    case 'circle':
      return ellipsePath(n(el, 'cx'), n(el, 'cy'), n(el, 'r'), n(el, 'r'));
    case 'ellipse':
      return ellipsePath(n(el, 'cx'), n(el, 'cy'), n(el, 'rx'), n(el, 'ry'));
    case 'rect':
      return rectPath(n(el, 'x'), n(el, 'y'), n(el, 'width'), n(el, 'height'), n(el, 'rx', n(el, 'ry')));
  }
  return null;
}

const CAPS: Record<string, 0 | 1 | 2> = { butt: 0, round: 1, square: 2 };
const JOINS: Record<string, 0 | 1 | 2> = { miter: 0, round: 1, bevel: 2 };

function inherit(p: Paint, el: XmlElement): Paint {
  const a = el.attrs;
  // Inline style declarations count like attributes.
  const st: Record<string, string> = {};
  for (const decl of (a.style ?? '').split(';')) {
    const [k, v] = decl.split(':').map((x) => x?.trim());
    if (k && v) st[k] = v;
  }
  const g = (k: string) => st[k] ?? a[k];
  return {
    fill: g('fill') !== undefined ? rgb(g('fill')) : p.fill,
    stroke: g('stroke') !== undefined ? rgb(g('stroke')) : p.stroke,
    width: g('stroke-width') !== undefined ? Number(g('stroke-width')) : p.width,
    cap: g('stroke-linecap') !== undefined ? (CAPS[g('stroke-linecap')] ?? 0) : p.cap,
    join: g('stroke-linejoin') !== undefined ? (JOINS[g('stroke-linejoin')] ?? 0) : p.join,
    dash: g('stroke-dasharray') !== undefined ? (g('stroke-dasharray') === 'none' ? [] : g('stroke-dasharray').split(/[\s,]+/).filter(Boolean).map(Number)) : p.dash,
    evenOdd: g('fill-rule') !== undefined ? g('fill-rule') === 'evenodd' : p.evenOdd,
  };
}

/** Width of a stroke after a transform (its mean scale). */
const scaleOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

interface Gradient {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stops: { o: number; c: RGB }[];
}

/** Reads the SVG into drawing commands in page space (pt, y down). */
export function vectorPicture(svg: string): VectorPicture {
  const root = parseXml(svg);
  const vb = (root.attrs.viewBox ?? '').split(/[\s,]+/).map(Number);
  const pt = (v: string | undefined, d: number) => {
    const m = /^([\d.]+)(pt|px|mm|cm|in)?$/.exec(v ?? '');
    if (!m) return d;
    const f = { pt: 1, px: 0.75, mm: 72 / 25.4, cm: 72 / 2.54, in: 72 }[m[2] ?? 'px'] ?? 1;
    return Number(m[1]) * f;
  };
  const [vx, vy, vw, vh] = vb.length === 4 ? vb : [0, 0, pt(root.attrs.width, 100), pt(root.attrs.height, 100)];
  const width = pt(root.attrs.width, vw);
  const height = pt(root.attrs.height, vh);
  const base: Matrix = [width / vw, 0, 0, height / vh, (-vx * width) / vw, (-vy * height) / vh];
  const cmds: Cmd[] = [];
  const grads = new Map<string, Gradient>();
  const masks = new Map<string, XmlElement>();
  const collect = (el: XmlElement) => {
    if (el.name === 'linearGradient' && el.attrs.id) {
      grads.set(el.attrs.id, {
        x1: n(el, 'x1'),
        y1: n(el, 'y1'),
        x2: n(el, 'x2'),
        y2: n(el, 'y2'),
        stops: el.children.filter((s) => s.name === 'stop').map((s) => ({ o: Number(s.attrs.offset ?? 0), c: (rgb(s.attrs['stop-color']) as RGB) ?? [0, 0, 0] })),
      });
    } else if (el.name === 'mask' && el.attrs.id) masks.set(el.attrs.id, el);
    el.children.forEach(collect);
  };
  collect(root);
  const ref = (v: unknown) => (typeof v === 'string' ? /url\(#([^)]+)\)/.exec(v)?.[1] : undefined);

  const draw = (d: Seg[], p: Paint, m: Matrix) => {
    if (!d.length) return;
    const td = apply(m, d);
    const fill = Array.isArray(p.fill) ? p.fill : undefined;
    const stroke = Array.isArray(p.stroke) ? p.stroke : undefined;
    const k = scaleOf(m);
    if (!fill && !stroke) return;
    cmds.push({ t: 'draw', d: td, fill, stroke, width: p.width * k, cap: p.cap, join: p.join, dash: p.dash.map((x) => x * k), evenOdd: p.evenOdd });
  };

  /** A line stroked with a colour blend: pieces in the colours along it. */
  const gradientLine = (d: Seg[], g: Gradient, p: Paint, m: Matrix) => {
    if (d.length !== 2 || d[0][0] !== 'M' || d[1][0] !== 'L') {
      draw(d, { ...p, stroke: g.stops[0]?.c ?? [0, 0, 0] }, m);
      return;
    }
    const [x1, y1] = [d[0][1], d[0][2]];
    const [x2, y2] = [d[1][1], d[1][2]];
    const gl2 = (g.x2 - g.x1) ** 2 + (g.y2 - g.y1) ** 2 || 1;
    const offAt = (t: number) => (((x1 + (x2 - x1) * t - g.x1) * (g.x2 - g.x1) + (y1 + (y2 - y1) * t - g.y1) * (g.y2 - g.y1)) / gl2);
    const colorAt = (o: number): RGB => {
      const st = g.stops;
      if (!st.length) return [0, 0, 0];
      if (o <= st[0].o) return st[0].c;
      for (let i = 1; i < st.length; i++)
        if (o <= st[i].o) {
          const f = (o - st[i - 1].o) / (st[i].o - st[i - 1].o || 1);
          return [0, 1, 2].map((j) => st[i - 1].c[j] + (st[i].c[j] - st[i - 1].c[j]) * f) as RGB;
        }
      return st[st.length - 1].c;
    };
    const N = 12;
    for (let i = 0; i < N; i++) {
      const [t0, t1] = [i / N, (i + 1) / N];
      const cap = i === 0 || i === N - 1 ? p.cap : 0;
      const piece: Seg[] = [['M', x1 + (x2 - x1) * t0, y1 + (y2 - y1) * t0], ['L', x1 + (x2 - x1) * t1, y1 + (y2 - y1) * t1]];
      // Inner pieces overlap a little so no hairline gaps show.
      if (i < N - 1) (piece[1] as number[])[1] += (x2 - x1) * 0.01, ((piece[1] as number[])[2] += (y2 - y1) * 0.01);
      draw(piece, { ...p, stroke: colorAt(offAt((t0 + t1) / 2)), cap: cap as 0 | 1 | 2 }, m);
    }
  };

  /** A mask of a white rectangle and black lines: clip to the rectangle without the lines. */
  const maskClip = (mask: XmlElement, m: Matrix): boolean => {
    const outer: Seg[] = [];
    const holes: Seg[] = [];
    for (const c of mask.children) {
      const fill = rgb(c.attrs.fill);
      const geo = geometry(c);
      if (!geo) continue;
      if (c.name === 'rect' && Array.isArray(fill) && fill[0] > 0.5) outer.push(...geo);
      else if (c.name === 'line') {
        const [x1, y1, x2, y2] = [n(c, 'x1'), n(c, 'y1'), n(c, 'x2'), n(c, 'y2')];
        const len = Math.hypot(x2 - x1, y2 - y1) || 1;
        const w = n(c, 'stroke-width', 1) / 2;
        const [nx, ny] = [(-(y2 - y1) / len) * w, ((x2 - x1) / len) * w];
        holes.push(['M', x1 + nx, y1 + ny], ['L', x2 + nx, y2 + ny], ['L', x2 - nx, y2 - ny], ['L', x1 - nx, y1 - ny], ['Z']);
      }
    }
    if (!outer.length) return false;
    cmds.push({ t: 'clip', d: apply(m, [...outer, ...holes]), evenOdd: true });
    return true;
  };

  const walk = (el: XmlElement, p: Paint, m: Matrix) => {
    if (['metadata', 'defs', 'mask', 'linearGradient', 'title', 'desc', 'clipPath', 'text', 'style'].includes(el.name)) return;
    if (el.attrs.display === 'none' || el.attrs.visibility === 'hidden') return;
    const paint = inherit(p, el);
    const mm = el.attrs.transform ? mul(m, parseTransform(el.attrs.transform)) : m;
    if (el.name === 'g' || el.name === 'svg') {
      const maskId = ref(el.attrs.mask);
      const mask = maskId ? masks.get(maskId) : undefined;
      if (mask) {
        cmds.push({ t: 'save' });
        maskClip(mask, mm);
      }
      for (const c of el.children) walk(c, paint, mm);
      if (mask) cmds.push({ t: 'restore' });
      return;
    }
    const d = geometry(el);
    if (!d) return;
    // A line has no inside to fill.
    if (el.name === 'line') paint.fill = 'none';
    const gs = ref(paint.stroke);
    const grad = gs ? grads.get(gs) : undefined;
    if (grad) {
      if (Array.isArray(paint.fill)) draw(d, { ...paint, stroke: 'none' }, mm);
      gradientLine(d, grad, paint, mm);
      return;
    }
    draw(d, paint, mm);
  };
  // SVG defaults: black fill, no stroke, width 1, butt caps, miter joins.
  for (const c of root.children) walk(c, { fill: [0, 0, 0], stroke: 'none', width: 1, cap: 0, join: 0, dash: [], evenOdd: false }, base);
  return { width, height, base: ID, cmds };
}

const f = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};

/** Path operators shared by PDF and PostScript (y flipped to the page's y-up space). */
function pathOps(d: Seg[], h: number, ps: boolean): string {
  const y = (v: number) => f(h - v);
  return d
    .map((s) => {
      if (s[0] === 'M') return `${f(s[1])} ${y(s[2])} ${ps ? 'moveto' : 'm'}`;
      if (s[0] === 'L') return `${f(s[1])} ${y(s[2])} ${ps ? 'lineto' : 'l'}`;
      if (s[0] === 'C') return `${f(s[1])} ${y(s[2])} ${f(s[3])} ${y(s[4])} ${f(s[5])} ${y(s[6])} ${ps ? 'curveto' : 'c'}`;
      return ps ? 'closepath' : 'h';
    })
    .join('\n');
}

const col = (c: RGB) => c.map((v) => f(v)).join(' ');

function pdfContent(pic: VectorPicture): string {
  const h = pic.height;
  // SVG's default mitre limit.
  const out: string[] = ['4 M'];
  for (const c of pic.cmds) {
    if (c.t === 'save') out.push('q');
    else if (c.t === 'restore') out.push('Q');
    else if (c.t === 'clip') out.push(`${pathOps(c.d, h, false)}\n${c.evenOdd ? 'W*' : 'W'} n`);
    else {
      const ops = [pathOps(c.d, h, false)];
      if (c.stroke) ops.unshift(`${col(c.stroke)} RG ${f(c.width)} w ${c.cap} J ${c.join} j [${c.dash.map(f).join(' ')}] 0 d`);
      if (c.fill) ops.unshift(`${col(c.fill)} rg`);
      const paint = c.fill && c.stroke ? (c.evenOdd ? 'B*' : 'B') : c.fill ? (c.evenOdd ? 'f*' : 'f') : 'S';
      out.push(`${ops.join('\n')}\n${paint}`);
    }
  }
  return out.join('\n');
}

/** A one-page vector PDF (PDF 1.4) of the picture. `title` goes into the document information. */
export function toPdf(svg: string, title = 'Chemical structure', producer = 'CSZ'): Uint8Array {
  const pic = vectorPicture(svg);
  const content = pdfContent(pic);
  const enc = new TextEncoder();
  const pdfString = (s: string) => `(${s.replace(/[\\()]/g, (m) => `\\${m}`).replace(/[^\x20-\x7e]/g, '?')})`;
  const now = new Date();
  const p2 = (v: number) => String(v).padStart(2, '0');
  const date = `D:${now.getUTCFullYear()}${p2(now.getUTCMonth() + 1)}${p2(now.getUTCDate())}${p2(now.getUTCHours())}${p2(now.getUTCMinutes())}${p2(now.getUTCSeconds())}Z`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(pic.width)} ${f(pic.height)}] /Contents 4 0 R /Resources << >> >>`,
    `<< /Length ${enc.encode(content).length} >>\nstream\n${content}\nendstream`,
    `<< /Title ${pdfString(title)} /Producer ${pdfString(producer)} /Creator ${pdfString(producer)} /CreationDate (${date}) >>`,
  ];
  let body = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  const parts: Uint8Array[] = [];
  let len = 0;
  const push = (s: string) => {
    const b = s.startsWith('%PDF') ? Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 0xff) : enc.encode(s);
    parts.push(b);
    len += b.length;
  };
  push(body);
  objs.forEach((o, i) => {
    offsets.push(len);
    push(`${i + 1} 0 obj\n${o}\nendobj\n`);
  });
  const xref = len;
  body = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  push(body);
  const out = new Uint8Array(len);
  let at = 0;
  for (const b of parts) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}

/** Encapsulated PostScript (EPSF 3.0) of the picture, for programs and journals that take EPS. */
export function toEps(svg: string, title = 'Chemical structure', creator = 'CSZ'): string {
  const pic = vectorPicture(svg);
  const h = pic.height;
  const out: string[] = [
    '%!PS-Adobe-3.0 EPSF-3.0',
    `%%BoundingBox: 0 0 ${Math.ceil(pic.width)} ${Math.ceil(pic.height)}`,
    `%%HiResBoundingBox: 0 0 ${f(pic.width)} ${f(pic.height)}`,
    `%%Title: ${title.replace(/[^\x20-\x7e]/g, '?')}`,
    `%%Creator: ${creator.replace(/[^\x20-\x7e]/g, '?')}`,
    '%%LanguageLevel: 2',
    '%%Pages: 1',
    '%%EndComments',
    '%%Page: 1 1',
    'save',
    '4 setmiterlimit',
  ];
  for (const c of pic.cmds) {
    if (c.t === 'save') out.push('gsave');
    else if (c.t === 'restore') out.push('grestore');
    else if (c.t === 'clip') out.push(`newpath\n${pathOps(c.d, h, true)}\n${c.evenOdd ? 'eoclip' : 'clip'} newpath`);
    else {
      const p = `newpath\n${pathOps(c.d, h, true)}`;
      if (c.fill && c.stroke) out.push(`${p}\ngsave ${col(c.fill)} setrgbcolor ${c.evenOdd ? 'eofill' : 'fill'} grestore`);
      else if (c.fill) out.push(`${p}\n${col(c.fill)} setrgbcolor ${c.evenOdd ? 'eofill' : 'fill'}`);
      if (c.stroke) {
        if (!c.fill) out.push(p);
        out.push(`${col(c.stroke)} setrgbcolor ${f(c.width)} setlinewidth ${c.cap} setlinecap ${c.join} setlinejoin [${c.dash.map(f).join(' ')}] 0 setdash stroke`);
      }
    }
  }
  out.push('restore', 'showpage', '%%EOF', '');
  return out.join('\n');
}
